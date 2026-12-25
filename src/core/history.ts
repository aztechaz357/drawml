import { createHash } from 'node:crypto';
import { type Mention, mentions } from './rename';
import { splitText } from './sections';

/** ページ（見出しの番号。0 から）ごとの、id の付け替え（前回そろえたときの id → 今の id）。 */
export type Renames = ReadonlyMap<number, ReadonlyMap<string, string>>;

/** 名前の変更 1 回。 */
interface Step {
  n: number;
  from: string;
  to: string;
  /** 変えたページ。見出しがなければ、name は undefined。 */
  index: number;
  name: string | undefined;
}

/** 保存しておき、次に開いたときに続きから使うための形。 */
export interface Saved {
  done: Step[];
  synced: Step[];
}

/**
 * 1 つのテキストで行った「シンボルの名前変更」を、次に図とそろえるまで覚えておく。
 *
 * ラベルも一緒に変えると、テキストを比べるだけでは同じ図形だと分からないため。
 * 元に戻した変更は使わず、やり直したらまた使う。
 */
// @trace SPEC-VSC-024
export class RenameHistory {
  /** 今のテキストに入っている変更。古い順。 */
  private done: Step[];
  /** 前回そろえたときの done。 */
  private synced: Step[];
  /** これまでのすべての変更。 */
  private readonly all: Step[];
  /** これまでのテキスト（の要約）ごとの done。元に戻す・やり直すと、同じテキストに戻る。 */
  private readonly states = new Map<string, Step[]>();
  private names: (string | undefined)[];
  /** 頼まれたが、まだテキストに入っていない変更。確かめる画面で取りやめることもある。 */
  private asked: { step: Step; text: string } | undefined;

  constructor(text: string, saved: Saved = { done: [], synced: [] }) {
    this.done = saved.done;
    this.synced = saved.synced;
    this.all = [...saved.done, ...saved.synced];
    this.names = namesOf(text);
  }

  /** 名前の変更を頼まれたとき。found は書き換えるところのすべてで、id と page は共通。 */
  ask(text: string, found: Mention[], to: string): void {
    const [first] = found;
    if (!first) return;
    const index = Math.max(0, first.page - 1);
    this.names = namesOf(text);
    const n = Math.max(0, ...this.all.map((s) => s.n)) + 1;
    this.states.set(hashOf(text), this.done);
    const step = { n, from: first.id, to, index, name: this.names[index] };
    this.asked = { step, text: replaceAll(text, found, to) };
  }

  /** テキストが変わったとき。isHistory は、元に戻すかやり直しによる変更か。 */
  changed(text: string, isHistory: boolean): void {
    const { asked } = this;
    this.asked = undefined;
    if (!asked && this.all.length === 0) return;
    this.follow(namesOf(text));
    const key = hashOf(text);
    const known = isHistory ? this.states.get(key) : undefined;
    if (known) this.done = known;
    else if (asked?.text === text) {
      this.done = [...this.done, asked.step];
      this.all.push(asked.step);
    } else this.done = this.withoutReverted(text, isHistory);
    this.states.set(key, this.done);
  }

  /** 名前が前のものに戻っている変更を除く。変更をまとめて捨てたときは、続けて変えたものも一度に戻る。 */
  private withoutReverted(text: string, isHistory: boolean): Step[] {
    const defined = new Set(
      mentions(text).flatMap((m) =>
        m.isDefinition ? [JSON.stringify([Math.max(0, m.page - 1), m.id])] : [],
      ),
    );
    const has = (page: number | undefined, id: string) =>
      page !== undefined && defined.has(JSON.stringify([page, id]));
    // そろえた後に前と同じ名前を書いただけのものは、別の図形
    const isKept = (step: Step) => !isHistory && this.synced.some((s) => s.n === step.n);
    const reverted = new Set<Step>();
    const seen = new Set<Step>();
    [...this.done].reverse().forEach((last, i, latest) => {
      // 続けて変えた途中のものは、最後の名前と一緒に見る
      if (seen.has(last)) return;
      const page = this.pageOf(last);
      const chain: Step[] = [];
      let id = last.to;
      for (const step of latest.slice(i)) {
        if (step.to !== id || seen.has(step) || this.pageOf(step) !== page) continue;
        seen.add(step);
        chain.push(step);
        id = step.from;
      }
      // 切り取って貼る間のように、どの名前もないだけなら戻したとはみなさない
      if (has(page, last.to)) return;
      const kept = chain.findIndex(isKept);
      const at = chain.findIndex((step) => has(page, step.from));
      if (at < 0 || (kept >= 0 && kept <= at)) return;
      for (const step of chain.slice(0, at + 1)) reverted.add(step);
    });
    return reverted.size > 0 ? this.done.filter((s) => !reverted.has(s)) : this.done;
  }

  /** 今の状態の目印。そろえ終わったら、これを sync に渡す。 */
  mark(): readonly unknown[] {
    return [...this.done];
  }

  /** mark を取ったときのテキストと図をそろえた。その後の変更は、次にそろえるまで残す。 */
  sync(mark: readonly unknown[]): void {
    this.synced = [...(mark as Step[])];
  }

  /** 前回そろえてから今までの、id の付け替え。 */
  renames(): Renames {
    const pages = new Map<number, Map<string, string>>();
    const apply = (step: Step, from: string, to: string) => {
      const page = this.pageOf(step);
      if (page === undefined) return;
      const ids = pages.get(page) ?? new Map<string, string>();
      pages.set(page, ids);
      const origin = [...ids].findLast(([, now]) => now === from)?.[0];
      // 名前を変えて空いた id を、後から足した図形に使ったもの。前回の図にはない
      if (origin === undefined && ids.has(from)) return;
      // 後から変えたものほど後ろに置く
      ids.delete(origin ?? from);
      ids.set(origin ?? from, to);
    };
    // 前回そろえた後に変わったところだけをたどる
    const fork = this.done.findIndex((step, i) => step.n !== this.synced[i]?.n);
    const same = fork < 0 ? this.done.length : fork;
    for (const step of this.synced.slice(same).reverse()) apply(step, step.to, step.from);
    for (const step of this.done.slice(same)) apply(step, step.from, step.to);
    for (const [page, ids] of pages) {
      // 同じ名前に変えたものが 2 つあれば、先のものは、名前を譲る前に消した図形
      const used = new Set<string>();
      for (const [from, to] of [...ids].reverse()) {
        if (from === to || used.has(to)) ids.delete(from);
        used.add(to);
      }
      if (ids.size === 0) pages.delete(page);
    }
    return pages;
  }

  /** 次に開いたときのために保存するもの。覚えておく変更がなければ undefined。 */
  save(): Saved | undefined {
    return this.renames().size > 0 ? { done: this.done, synced: this.synced } : undefined;
  }

  private pageOf({ index, name }: Step): number | undefined {
    if (this.names[index] === name && index < this.names.length) return index;
    const at = this.names.indexOf(name);
    return at >= 0 && at === this.names.lastIndexOf(name) ? at : undefined;
  }

  /** 見出しの書き換えと、ページの並べ替えに付いていく。 */
  private follow(names: (string | undefined)[]): void {
    const before = this.names;
    const changed = names.flatMap((name, i) => (name === before[i] ? [] : [i]));
    const [at] = changed;
    if (at === undefined && names.length === before.length) return;
    const places = this.all.map((step) => this.pageOf(step));
    this.names = names;
    const isRenamed = changed.length === 1 && names.length === before.length;
    this.all.forEach((step, i) => {
      const place = places[i];
      if (place === undefined) return;
      if (isRenamed && place === at) step.name = names[place];
      step.index = this.pageOf(step) ?? place;
    });
  }
}

/** 内容が同じかを比べるための、短い文字列。 */
export const hashOf = (text: string) => createHash('sha256').update(text).digest('hex');

const namesOf = (text: string) => splitText(text).sections.map((s) => s.name);

function replaceAll(text: string, found: Mention[], to: string): string {
  const lines = text.split('\n');
  for (const { id, line, start } of [...found].reverse()) {
    const raw = lines[line] as string;
    lines[line] = raw.slice(0, start) + to + raw.slice(start + id.length);
  }
  return lines.join('\n');
}
