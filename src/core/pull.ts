import { mergeMembers } from './classes';
import { followColumns } from './columns';
import { DrawioFile } from './drawio';
import { friendlyIds, readDiagram } from './extract';
import { format } from './formatter';
import { alignJoints, writtenBalls } from './joint';
import { matchEdges, samePlace } from './match';
import { t } from './messages';
import {
  type Arrow,
  arrowText,
  canonical,
  type Diagram,
  type DiagramEdge,
  type DiagramNode,
  drawnLabel,
  END_LABELS,
  ENDS,
  type End,
  type EndLabel,
  endText,
  flipArrow,
  isRelation,
  LOOSE,
  sameEnds,
} from './model';
import { type Item, Outline } from './outline';
import { parse } from './parser';
import { findRenames, renameDiagram } from './rename';
import { isCard, writtenGroups } from './sysml';

export interface PullResult {
  text: string;
  /** id を付け替えた後の図。付け替えがなければ、元の文字列のまま。 */
  xml: string;
  /** 図の今の内容。次に反映するときの「前回のテキスト」になる。 */
  base: string;
  /** テキストと図の両方で変わっていて、テキスト側を残したもの。 */
  conflicts: string[];
}

/**
 * 図で変えたところだけを、書いた体裁を残してテキストに取り込む。
 *
 * base は前回そろえたときのテキスト。base と図の違いを、人が図で変えたところとみなす。
 * base がなければ、今のテキストを base とみなし、削除だけを止める。
 * text に書き間違いがあってはならない。
 * isDraft なら、テキストで変えた id を図に付け替えない。保存したときに付け替える。
 * asked は、人が「シンボルの名前変更」で変えた id。
 */
// @trace SPEC-PUL-006 SPEC-PUL-007
export function pull(
  source: string,
  text: string,
  base?: string,
  isDraft = false,
  asked: ReadonlyMap<string, string> = new Map(),
): PullResult {
  const current = parse(text).diagram;
  const written = base === undefined ? current : parse(base).diagram;
  const file = DrawioFile.parse(source);
  // 図の側を先に新しい id にそろえると、後は id が変わっていないのと同じに扱える
  const { known: certain, aside } = trusted(file, written, current, asked);
  const moved = new Map(
    [...findRenames(written, current, certain)].filter(
      ([from, id]) => certain.has(from) || !file.cells.has(id),
    ),
  );
  if (aside.size > 0) file.rename(aside);
  const isMoved = [...moved.keys()].some((id) => file.cells.has(id));
  if (isMoved) file.rename(moved);
  const balls = writtenBalls(file, current);
  const groups = writtenGroups(current);
  const old = alignJoints(file, renameDiagram(written, moved), balls);
  const known = new Set([...current.nodes, ...old.nodes].map((n) => n.id));
  const renamed = friendlyIds(
    file,
    readDiagram(file, known, balls, groups).diagram.nodes.filter((n) => !known.has(n.id)),
    [...known, ...moved.keys()],
  );
  if (renamed.size > 0) file.rename(renamed);
  const now = readDiagram(file, known, balls, groups).diagram;

  const merged = new Merger(text, current, old, now, base !== undefined).run();
  if (isDraft && isMoved) file.rename(new Map([...moved].map(([from, to]) => [to, from])));
  const broken = parse(merged.text).errors.length > 0;
  return {
    text: broken ? text : merged.text,
    xml: renamed.size + aside.size > 0 || (isMoved && !isDraft) ? file.serialize() : source,
    base: format(
      isDraft
        ? readDiagram(
            file,
            written.nodes.map((n) => n.id),
            writtenBalls(file, written),
            writtenGroups(written),
          ).diagram
        : now,
    ),
    conflicts: broken ? [t().cannotExpress] : merged.conflicts,
  };
}

/**
 * 人が変えた id のうち、確かに使えるもの（known）。
 *
 * 新しい id が図でほかのものに使われていれば、そちらを空いている id に移して、上書きを防ぐ。
 * テキストで消したものは known に、図で足したものは aside に入れる。
 */
// @trace SPEC-PAT-042
function trusted(
  file: DrawioFile,
  written: Diagram,
  current: Diagram,
  asked: ReadonlyMap<string, string>,
): { known: Map<string, string>; aside: Map<string, string> } {
  const [old, now] = [index(written), index(current)];
  const isUsable = ([from, to]: [string, string]) => {
    const [cell, other] = [file.cells.get(from), file.cells.get(to)];
    const isFree = !other || other.isVertex || other.isEdge;
    return old.has(from) && now.has(to) && (!cell || cell.isVertex) && isFree;
  };
  const pairs = [...asked].filter(isUsable);
  const known = new Map(pairs);
  const aside = new Map<string, string>();
  const used = new Set([...file.cells.keys(), ...old.keys(), ...now.keys()]);
  for (const [, to] of pairs) {
    if (known.has(to) || !(file.cells.has(to) || old.has(to))) continue;
    let n = 2;
    while (used.has(`${to}_${n}`)) n++;
    used.add(`${to}_${n}`);
    (old.has(to) ? known : aside).set(to, `${to}_${n}`);
  }
  return { known, aside };
}

const index = (d: Diagram) => new Map(d.nodes.map((n) => [n.id, n]));

class Merger {
  private readonly outline: Outline;
  private readonly conflicts: string[] = [];
  private readonly current: Diagram;
  private readonly old: Diagram;
  /** -o)- と書いた行か。current の矢印と同じ順。 */
  private readonly isFlipped: boolean[];
  private readonly currentNodes: Map<string, DiagramNode>;
  private readonly oldNodes: Map<string, DiagramNode>;
  private readonly nowNodes: Map<string, DiagramNode>;

  constructor(
    text: string,
    current: Diagram,
    old: Diagram,
    private readonly now: Diagram,
    private readonly canRemove: boolean,
  ) {
    this.outline = new Outline(text);
    this.isFlipped = current.edges.map((e) => e.arrow === '-o)-');
    this.current = { ...current, edges: current.edges.map(canonical) };
    this.old = { ...old, edges: old.edges.map(canonical) };
    this.currentNodes = index(current);
    this.oldNodes = index(old);
    this.nowNodes = index(now);
  }

  run(): { text: string; conflicts: string[] } {
    const addEdges = this.mergeEdges();
    this.removeNodes();
    this.updateNodes();
    this.addNodes();
    this.moveNodes();
    addEdges();
    return { text: this.outline.toString(), conflicts: this.conflicts };
  }

  /** 取り込んだ後の、クラスの行か表の列。 */
  private mergedMembers(id: string): string[] | undefined {
    const [before, mine, after] = [this.oldNodes, this.currentNodes, this.nowNodes].map((nodes) =>
      nodes.get(id),
    );
    if (!mine) return before ? undefined : after?.members;
    return (before && after && this.merge(before, mine, after)) ?? mine.members;
  }

  /** 今ある矢印の行を直す。ノードがそろってから行う変更は、後で呼ぶ関数にして返す。 */
  // @trace SPEC-PUL-001 SPEC-PUL-005 SPEC-PUL-009 SPEC-PUL-012 SPEC-PUL-016 SPEC-PUL-018 SPEC-PUL-021
  private mergeEdges(): () => void {
    const lines = [...this.outline.edges];
    const toNow = matchEdges(this.old.edges, this.now.edges, true);
    const toOld = matchEdges(this.current.edges, this.old.edges, true);
    const toCurrent = new Map([...toOld].map(([c, o]) => [o, c]));
    const used = new Set<string>();
    const later: (() => void)[] = [];
    /** 両端が変わる行の、変わった後の姿。 */
    const ends = new Map<number, DiagramEdge>();
    /** 端の列を、今のテキストか、取り込んだ後のテキストでの書き方に直す。 */
    const inText = (edge: DiagramEdge) =>
      followColumns(
        edge,
        (id) => this.oldNodes.get(id)?.members,
        (id) => this.currentNodes.get(id)?.members,
      );
    const inMerged = (edge: DiagramEdge) =>
      followColumns(
        edge,
        (id) => this.nowNodes.get(id)?.members,
        (id) => this.mergedMembers(id),
      );

    this.old.edges.forEach((old, o) => {
      const c = toCurrent.get(o);
      const after = this.now.edges[toNow.get(o) ?? -1];
      if (c === undefined) return;
      const line = lines[c] as (typeof lines)[number];
      let [before, mine] = [old, this.current.edges[c] as DiagramEdge];
      const name = arrowText(mine);
      if (!after) {
        if (!this.canRemove) return;
        if (sameEdge(mine, inText(before))) {
          this.outline.removeEdge(line);
          toOld.set(c, -1);
        } else {
          this.conflicts.push(t().keptChanged(name));
        }
        return;
      }
      const end = movedToEnd(before, after);
      if (end) {
        before = labelAtEnd(before, end);
        if (mine.label !== '' && sameEnds(mine, old)) {
          const { label } = mine;
          mine = labelAtEnd(mine, end);
          later.push(() => {
            this.outline.setEdge(line, 'label', '');
            this.outline.setEdge(line, end, label);
          });
        }
      }
      const isKind = [before, mine, after].some((e) => isRelation(e.arrow));
      if (isKind && !sameMark(after, before) && !sameMark(mine, after)) {
        // 関係の種類は矢印とラベルの両方で決まるので、まとめて書き換える
        if (sameMark(mine, before)) {
          later.push(() => {
            this.setEdge(line, 'label', after.label, false);
            this.setEdge(line, 'arrow', after.arrow, this.isFlipped[c] ?? false);
          });
        } else this.conflicts.push(t().bothChanged(name, 'arrow'));
      }
      const [was, is, written] = [before, after, mine];
      for (const end of ENDS) {
        const value = endText(is, end);
        if (value === endText(was, end)) continue;
        const next = endText(inMerged(is), end);
        if (endText(written, end) === next) continue;
        if (endText(written, end) !== endText(inText(was), end)) {
          this.conflicts.push(t().bothChanged(name, end));
          continue;
        }
        later.push(() => {
          if (this.hasEnd(is[end])) this.setEdge(line, end, next, this.isFlipped[c] ?? false);
        });
        // 図でつなぎ替えたら、前の相手は使われなくなる
        if (this.willHave(is[end])) ends.set(c, { ...(ends.get(c) ?? mine), [end]: is[end] });
      }
      for (const part of ['arrow', 'label', ...END_LABELS] as const) {
        if (isKind && (part === 'arrow' || part === 'label')) continue;
        const value = is[part] ?? '';
        const mineValue = written[part] ?? '';
        if (value === (was[part] ?? '') || mineValue === value) continue;
        if (mineValue !== (was[part] ?? '')) {
          this.conflicts.push(t().bothChanged(name, part));
          continue;
        }
        later.push(() => this.setEdge(line, part, value, this.isFlipped[c] ?? false));
      }
    });
    this.current.edges.forEach((e, c) => {
      const { source, target } = ends.get(c) ?? e;
      if (toOld.get(c) !== -1) used.add(source).add(target);
    });
    this.usedByEdges = used;

    const mineOnly = this.current.edges.filter((_, c) => !toOld.has(c));
    const matched = new Set(toNow.values());
    this.now.edges.forEach((drawn, n) => {
      if (matched.has(n)) return;
      const edge = inMerged(drawn);
      const same = mineOnly.findIndex(
        (e) => samePlace(e, edge) && drawnLabel(e) === drawnLabel(edge) && sameEnds(e, edge),
      );
      if (same >= 0) {
        mineOnly.splice(same, 1);
        return;
      }
      later.push(() => {
        // 相手をテキスト側で消していれば、次の反映で図からも消える
        if (this.hasEnd(edge.source) && this.hasEnd(edge.target)) {
          this.outline.addEdge(edge);
        }
      });
    });
    return () => {
      for (const change of later) change();
    };
  }

  /** 矢印の端に書けるか。 */
  private hasEnd(id: string): boolean {
    return id === LOOSE || this.outline.has(id);
  }

  /** 取り込んだ後のテキストで、矢印の端に書けるようになるか。 */
  private willHave(id: string): boolean {
    return id === LOOSE || this.currentNodes.has(id) || !this.oldNodes.has(id);
  }

  /** 矢印の行の一部を変える。-o)- と書いた行では、向きを合わせる。 */
  private setEdge(
    line: Item,
    part: End | EndLabel | 'label' | 'arrow',
    value: string,
    isFlipped: boolean,
  ): void {
    const other = {
      source: 'target',
      target: 'source',
      label: 'label',
      arrow: 'arrow',
      sourceLabel: 'targetLabel',
      targetLabel: 'sourceLabel',
    } as const;
    if (!isFlipped) this.outline.setEdge(line, part, value);
    else if (part === 'arrow') this.outline.setEdge(line, part, flipArrow(value as Arrow));
    else this.outline.setEdge(line, other[part], value);
  }

  /** 残す矢印がつながっているノード。 */
  private usedByEdges = new Set<string>();

  // @trace SPEC-PUL-003 SPEC-PUL-019
  private removeNodes(): void {
    if (!this.canRemove) return;
    const samples = new Set(this.current.nodes.map((n) => n.like));
    for (const before of this.old.nodes) {
      const mine = this.currentNodes.get(before.id);
      if (!mine || this.nowNodes.has(before.id)) continue;
      const changed = !sameContent(mine, before);
      if (changed || this.usedByEdges.has(before.id) || samples.has(before.id)) {
        const { id } = before;
        this.conflicts.push(changed ? t().keptChanged(id) : t().keptUsed(id));
      } else {
        this.outline.removeNode(before.id);
      }
    }
  }

  // @trace SPEC-PUL-001 SPEC-PUL-005 SPEC-PUL-008
  private updateNodes(): void {
    for (const after of this.now.nodes) {
      const before = this.oldNodes.get(after.id);
      const mine = this.currentNodes.get(after.id);
      if (!before || !mine) continue;
      if (after.group && !before.group && isCard(mine.shape) && !sameContent(mine, before)) {
        // 図で形が崩れた。グループに書き直すと、テキストで変えた欄が消えてしまう
        this.conflicts.push(t().keptChanged(after.id));
        continue;
      }
      if (after.label !== before.label && mine.label !== after.label) {
        if (mine.label === before.label) this.outline.setLabel(after.id, after.label);
        else this.conflicts.push(t().bothChanged(after.id, 'label'));
      }
      // @trace SPEC-PUL-017
      const isPackage = after.shape === 'package' || (before.group && before.shape === 'package');
      if (
        after.shape !== before.shape &&
        mine.shape !== after.shape &&
        (!after.group || isPackage)
      ) {
        if (mine.shape === before.shape && mine.like === before.like) this.outline.setShape(after);
        else this.conflicts.push(t().bothChanged(after.id, 'shape'));
      }
      for (const key of ['id', 'text'] as const) {
        const [was, is] = [before.requirement?.[key], after.requirement?.[key]];
        const written = mine.requirement?.[key];
        if (was === undefined || is === undefined || written === undefined) continue;
        if (is === was || is === written) continue;
        if (written === was) this.outline.setField(after.id, key, is);
        else this.conflicts.push(t().bothChanged(after.id, key));
      }
      this.mergeMembers(before, mine, after);
      if (after.group && !before.group) this.outline.makeGroup(after.id);
      // @trace SPEC-PUL-022
      if (after.fill !== before.fill && mine.fill !== after.fill) {
        if (mine.fill === before.fill) this.outline.setFill(after.id, after.fill);
        else this.conflicts.push(t().bothChanged(after.id, 'fill'));
      }
      // 開いているか畳んでいるかの 2 つしかないので、両方で変えれば同じになる
      if (after.collapsed !== before.collapsed)
        this.outline.setCollapsed(after.id, after.collapsed === true);
    }
  }

  private merge(before: DiagramNode, mine: DiagramNode, after: DiagramNode) {
    if (!before.members || !mine.members || !after.members) return undefined;
    if (before.shape !== mine.shape || before.shape !== after.shape) return undefined;
    return mergeMembers(before.members, mine.members, after.members);
  }

  /** クラスの行と表の列を合わせる。テキストと図で別の行を変えていれば、両方を残す。 */
  // @trace SPEC-PUL-013 SPEC-PUL-015
  private mergeMembers(before: DiagramNode, mine: DiagramNode, after: DiagramNode): void {
    if (!before.members || !mine.members || !after.members) return;
    if (before.shape !== mine.shape || before.shape !== after.shape) return;
    const merged = this.merge(before, mine, after);
    if (merged) this.outline.setMembers({ ...mine, members: merged });
    else {
      const part = after.shape === 'table' ? 'columns' : 'members';
      this.conflicts.push(t().bothChanged(after.id, part));
    }
  }

  // @trace SPEC-PUL-002
  private addNodes(): void {
    const add = (node: DiagramNode) => {
      if (this.outline.has(node.id) || this.oldNodes.has(node.id)) return;
      const parent = this.nowNodes.get(node.parent ?? '');
      if (parent) add(parent);
      const home = this.home(node);
      // 崩れた図形をテキスト側でまとめたまま残したときは、部品の行を足せない
      if (home === null || !this.outline.isCard(home)) this.outline.addNode(node, home);
    };
    this.now.nodes.forEach(add);
  }

  // @trace SPEC-PUL-004
  private moveNodes(): void {
    let waiting = this.now.nodes.filter((after) => {
      const before = this.oldNodes.get(after.id);
      const mine = this.currentNodes.get(after.id);
      if (!before || !mine || after.parent === before.parent || after.parent === mine.parent) {
        return false;
      }
      if (mine.parent === before.parent) return true;
      this.conflicts.push(t().bothChanged(after.id, 'parent'));
      return false;
    });
    // 入れ子の内と外を入れ替えたときは、順番しだいで移せないので、移せるものから移す
    while (waiting.length > 0) {
      const rest = waiting.filter((n) => !this.outline.move(n.id, this.home(n)));
      if (rest.length === waiting.length) {
        for (const n of rest) this.conflicts.push(t().bothChanged(n.id, 'parent'));
        return;
      }
      waiting = rest;
    }
  }

  /** 入れる先。図での親をテキスト側で消していれば、その外側。 */
  private home(node: DiagramNode): string | null {
    let parent = node.parent;
    while (parent !== null && !this.outline.has(parent)) {
      parent = this.nowNodes.get(parent)?.parent ?? null;
    }
    return parent;
  }
}

const sameContent = (a: DiagramNode, b: DiagramNode) =>
  a.label === b.label &&
  a.shape === b.shape &&
  a.like === b.like &&
  a.fill === b.fill &&
  a.requirement?.id === b.requirement?.id &&
  a.requirement?.text === b.requirement?.text &&
  a.members?.join('\n') === b.members?.join('\n');

const sameMark = (a: DiagramEdge, b: DiagramEdge) => a.label === b.label && a.arrow === b.arrow;
const sameEdge = (a: DiagramEdge, b: DiagramEdge) =>
  samePlace(a, b) && sameMark(a, b) && sameEnds(a, b);

/** 中央に書いていたラベルが、図では端にあるなら、その端。前の版は、端に 1 つだけあるラベルを中央に書いていた。 */
function movedToEnd(before: DiagramEdge, after: DiagramEdge): EndLabel | undefined {
  const ends = END_LABELS.filter((end) => after[end]);
  const isMoved =
    before.label !== '' &&
    after.label === '' &&
    sameEnds(before, { ...after, sourceLabel: '', targetLabel: '' });
  return isMoved && ends.length === 1 && after[ends[0] as EndLabel] === before.label
    ? ends[0]
    : undefined;
}

const labelAtEnd = (edge: DiagramEdge, end: EndLabel): DiagramEdge => ({
  ...edge,
  label: '',
  [end]: edge.label,
});
