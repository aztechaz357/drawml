import { rearrange } from './arrange';
import { DrawioError, DrawioFile, EMPTY } from './drawio';
import { extract, readDiagram } from './extract';
import { fillMark, format } from './formatter';
import type { Renames } from './history';
import { t } from './messages';
import type { Diagram } from './model';
import { parse } from './parser';
import { type PatchResult, patch } from './patch';
import { type PullResult, pull } from './pull';
import { bodyOf, headerOf, type Section, splitText } from './sections';
import { reroute } from './wiring';

export { checkBook, readBook } from './sections';

/** 図の 1 ページ。xml は <diagram> の要素で、触らない限り元の文字列のまま。 */
interface Page {
  name: string;
  xml: string;
  /** 直前の空白。 */
  gap: string;
}

/**
 * 図のファイルを、ページごとの文字列に分けたもの。
 * 1 ページずつ取り出して書き換え、差し戻すので、ほかのページは 1 文字も変わらない。
 */
// @trace SPEC-PAT-028
class Book {
  private constructor(
    private readonly head: string,
    readonly pages: Page[],
    private readonly tail: string,
  ) {}

  static parse(source: string): Book {
    if (source.trim() === '') return new Book('<mxfile host="drawml">', [], '\n</mxfile>\n');
    const { pages: count, isBare } = DrawioFile.parse(source);
    if (isBare) {
      const model = source.replace(/^\s*<\?xml[^>]*\?>/, '').trim();
      const xml = `<diagram name="Page-1" id="page-1">${model}</diagram>`;
      return new Book('<mxfile>', [{ name: 'Page-1', xml, gap: '' }], '</mxfile>\n');
    }
    const pages: Page[] = [];
    let [head, end] = ['', 0];
    for (const found of source.matchAll(PAGE)) {
      const before = source.slice(end, found.index);
      const gap = pages.length > 0 ? before : (/\s*$/.exec(before)?.[0] ?? '');
      if (pages.length === 0) head = before.slice(0, before.length - gap.length);
      const name = NAME.exec(TAG.exec(found[0])?.[0] ?? '');
      pages.push({
        name: name ? decode(name[2] ?? name[3] ?? '') : `Page-${pages.length + 1}`,
        xml: found[0],
        gap,
      });
      end = found.index + found[0].length;
    }
    if (pages.length !== count) throw new DrawioError(t().noPage);
    return new Book(head, pages, source.slice(end));
  }

  toString(): string {
    return this.head + this.pages.map((p) => p.gap + p.xml).join('') + this.tail;
  }

  /** 新しいページを、at の位置に入れる。 */
  insert(at: number, name: string, file: string): Page {
    const page = { ...(Book.parse(file).pages[0] as Page) };
    page.gap = this.pages.at(-1)?.gap || '\n  ';
    let n = this.pages.length + 1;
    while (this.pages.some((p) => p.xml.includes(`id="page-${n}"`))) n++;
    page.xml = page.xml.replace(/ id="[^"]*"/, ` id="page-${n}"`);
    rename(page, name);
    this.pages.splice(at, 0, page);
    return page;
  }

  /** pages を、この順に並べる。ほかのページは、今の場所から動かさない。 */
  // @trace SPEC-PAT-030
  arrange(pages: Page[]): void {
    const slots = this.pages.flatMap((p, i) => (pages.includes(p) ? [i] : []));
    const gaps = this.pages.map((p) => p.gap);
    slots.forEach((slot, i) => {
      this.pages[slot] = pages[i] as Page;
    });
    this.pages.forEach((p, i) => {
      p.gap = gaps[i] as string;
    });
  }

  remove(page: Page): void {
    this.pages.splice(this.pages.indexOf(page), 1);
  }
}

const TAG = /^<diagram\b(?:"[^"]*"|'[^']*'|[^>"'])*>/;
const PAGE = /<diagram\b(?:"[^"]*"|'[^']*'|[^>"'])*?(?:\/>|>[\s\S]*?<\/diagram>)/g;
const NAME = /(\sname=)(?:"([^"]*)"|'([^']*)')/;

const decode = (value: string) =>
  value.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_, hex, dec, name) => {
    if (hex) return String.fromCodePoint(Number.parseInt(hex, 16));
    if (dec) return String.fromCodePoint(Number(dec));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[name as string] ?? '';
  });
const encode = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\n/g, '&#10;');

function rename(page: Page, name: string): void {
  if (page.name === name) return;
  page.name = name;
  const tag = TAG.exec(page.xml)?.[0] ?? '';
  const written = ` name="${encode(name)}"`;
  const next = NAME.test(tag)
    ? tag.replace(NAME, () => written)
    : tag.replace('<diagram', () => `<diagram${written}`);
  page.xml = next + page.xml.slice(tag.length);
}

/** 1 ページだけのファイル。 */
const alone = (page: Page) => `<mxfile>${page.xml}</mxfile>`;

/** alone を書き換えた結果を、ページに戻す。ページの名前や id を持つタグは、元の文字列のままにする。 */
function restore(page: Page, file: string): void {
  if (file === alone(page)) return;
  const xml = file.slice('<mxfile>'.length, file.lastIndexOf('</mxfile>'));
  page.xml = (TAG.exec(page.xml)?.[0] ?? '') + xml.replace(TAG, '');
}

/** 対応づけに使う、ページの名前と構造。構造は、要るときにだけ読む。 */
class Entry {
  private read: Diagram | undefined;

  constructor(
    readonly name: string,
    private readonly load: () => Diagram,
  ) {}

  get diagram(): Diagram {
    this.read ??= this.load();
    return this.read;
  }
}
const entryOf = (s: Section) => new Entry(s.name ?? '', () => parse(bodyOf(s)).diagram);
const entryOfPage = (p: Page) => {
  const file = alone(p);
  return new Entry(p.name, () => readDiagram(DrawioFile.parse(file)).diagram);
};

/**
 * 2 つの版の間で、ページを対応づける（from の番号 → to の番号）。
 * 名前が同じものを、中身の近い順に選ぶ。残りは、同じ id を持つものを、名前を変えただけとみなす。
 */
function matchPages(from: Entry[], to: Entry[]): Map<number, number> {
  const matched = new Map<number, number>();
  const used = new Set<number>();
  // その名前が 1 つずつしかなければ、中身を見るまでもない
  const only = (list: Entry[], name: string) => {
    const found = list.flatMap((e, i) => (e.name.trim() === name ? [i] : []));
    return found.length === 1 ? found[0] : undefined;
  };
  from.forEach((a, i) => {
    const name = a.name.trim();
    const j = only(to, name);
    if (j === undefined || only(from, name) === undefined) return;
    matched.set(i, j);
    used.add(j);
  });
  const restFrom = from.flatMap((_, i) => (matched.has(i) ? [] : [i]));
  const restTo = to.flatMap((_, j) => (used.has(j) ? [] : [j]));
  if (restFrom.length === 0 || restTo.length === 0) return matched;

  const idsOf = (list: Entry[], rest: number[]) =>
    new Map(rest.map((i) => [i, new Set(list[i]?.diagram.nodes.map((n) => n.id))]));
  const [idsFrom, idsTo] = [idsOf(from, restFrom), idsOf(to, restTo)];
  const pairs = restFrom.flatMap((i) =>
    restTo.flatMap((j) => {
      const shared = [...(idsFrom.get(i) ?? [])].filter((id) => idsTo.get(j)?.has(id)).length;
      const isSame = from[i]?.name.trim() === to[j]?.name.trim();
      if (!isSame && shared === 0) return [];
      const [a, b] = [from[i] as Entry, to[j] as Entry];
      return [{ i, j, isSame, shared, isEqual: format(a.diagram) === format(b.diagram) }];
    }),
  );
  pairs.sort(
    (a, b) =>
      Number(b.isSame) - Number(a.isSame) ||
      Number(b.isEqual) - Number(a.isEqual) ||
      b.shared - a.shared ||
      a.i - b.i ||
      a.j - b.j,
  );
  for (const { i, j } of pairs) {
    if (matched.has(i) || used.has(j)) continue;
    matched.set(i, j);
    used.add(j);
  }
  return matched;
}

const isSorted = (list: number[]) => list.every((n, i) => i === 0 || (list[i - 1] as number) < n);

/** 見出しのすぐ上のコメントを、前のページから切り離す。見出しと一緒に動かし、一緒に消すため。 */
function takeLeads(sections: Section[]): Map<Section, string[]> {
  const leads = new Map<Section, string[]>();
  sections.slice(1).forEach((section, i) => {
    const { lines } = sections[i] as Section;
    const last = lines.findLastIndex((l) => !l.trim().startsWith('#'));
    // 空行を挟まずに続いていれば、前のページのコメント
    if (last >= 0 && lines[last]?.trim() === '') leads.set(section, lines.splice(last + 1));
  });
  return leads;
}

const isPaged = (sections: Section[]) => sections[0]?.name !== undefined;

/** 全ページをテキストにする。1 ページだけなら、見出しを付けない。 */
// @trace SPEC-EXT-008
export function extractBook(source: string): { text: string; xml: string; hidden: number } {
  const book = Book.parse(source);
  if (book.pages.length <= 1) return extract(source);
  let hidden = 0;
  const texts = book.pages.map((page) => {
    const found = extract(alone(page));
    restore(page, found.xml);
    hidden += found.hidden;
    return `${headerOf(page.name)}\n${found.text}`;
  });
  return { text: texts.join('\n'), xml: book.toString(), hidden };
}

/** 見出しのないテキストを、最初のページだけに働かせる。 */
function onFirstPage<T extends { xml: string }>(source: string, run: (file: string) => T): T {
  const book = source.trim() === '' ? undefined : Book.parse(source);
  const first = book?.pages[0];
  if (!book || !first || book.pages.length === 1) return run(source);
  const result = run(alone(first));
  restore(first, result.xml);
  return { ...result, xml: book.toString() };
}

/** 前回のテキストのうち、最初のページの分。 */
function firstPageOf(source: string, base: string): string {
  const { sections } = splitText(base);
  if (!isPaged(sections)) return base;
  const first = Book.parse(source).pages[0] as Page;
  const at = matchPages([entryOfPage(first)], sections.map(entryOf)).get(0);
  return bodyOf(sections[at ?? 0] as Section);
}

/** 反映した後のテキストから、@like(id) を消す。図での形に名前があれば、それを書く。 */
// @trace SPEC-PAT-047
export function settleBook(source: string, text: string): string {
  if (!text.includes('@like(')) return text;
  const lines = text.split('\n');
  for (const { file, section } of pairPages(source, text)) {
    const { diagram, places } = parse(bodyOf(section));
    const likes = diagram.nodes.filter((n) => n.like !== undefined);
    if (likes.length === 0) continue;
    const drawn = readDiagram(DrawioFile.parse(file)).diagram.nodes;
    for (const { id, like } of likes) {
      const place = places.find((p) => p.id === id && p.isDefinition);
      const at = section.start + (place?.line ?? 0);
      const { shape, fill } = drawn.find((n) => n.id === id && !n.group) ?? {};
      const line = lines[at] ?? '';
      // ラベルの中に同じ文字があっても、行の終わりの方だけを見る
      const start = line.lastIndexOf(`@like(${like})`);
      const rest = line.slice(start + `@like(${like})`.length).trimEnd(); // 塗りと折りたたみの印
      // 見本から写した色も書く
      const color = fill && !/^\s*@fill\b/.test(rest) ? fillMark(fill) : undefined;
      const marks = [shape && `@${shape}`, color].filter(Boolean).join(' ');
      const end = line.endsWith('\r') ? '\r' : '';
      const head = line.slice(0, start);
      lines[at] = (marks ? head + marks : head.trimEnd()) + rest + end;
    }
  }
  return lines.join('\n');
}

/** テキストのページと、図の同じページの組。page は図での番号、file は 1 ページだけのファイル。 */
export function pairPages(
  source: string,
  text: string,
): { page: number; file: string; section: Section }[] {
  const pages = source.trim() === '' ? [] : Book.parse(source).pages;
  const { sections } = splitText(text);
  const found = isPaged(sections)
    ? matchPages(sections.map(entryOf), pages.map(entryOfPage))
    : new Map([[0, 0]]);
  return [...found].flatMap(([i, page]) => {
    const [section, target] = [sections[i], pages[page]];
    return section && target ? [{ page, file: alone(target), section }] : [];
  });
}

/** どのページでも、図形の上を通っている線だけを引き直す。ほかのページの文字列は変えない。 */
// @trace SPEC-PAT-034
export function rerouteBook(source: string): { xml: string; moved: number; left: number } {
  const book = Book.parse(source);
  if (book.pages.length <= 1) {
    const file = DrawioFile.parse(source);
    const counts = reroute(file);
    return { xml: counts.moved > 0 ? file.serialize() : source, ...counts };
  }
  const total = { moved: 0, left: 0 };
  for (const page of book.pages) {
    const file = DrawioFile.parse(alone(page));
    const { moved, left } = reroute(file);
    total.moved += moved;
    total.left += left;
    if (moved > 0) restore(page, file.serialize());
  }
  return { xml: total.moved > 0 ? book.toString() : source, ...total };
}

/** page 番目（0 から）のページだけを並べ直す。もう並んでいれば、元の文字列のまま。 */
// @trace SPEC-PAT-040
export function rearrangeBook(source: string, page: number): string {
  const book = Book.parse(source);
  const target = book.pages[page];
  if (!target) return source;
  const isAlone = book.pages.length === 1;
  const file = DrawioFile.parse(isAlone ? source : alone(target));
  if (!rearrange(file)) return source;
  if (isAlone) return file.serialize();
  restore(target, file.serialize());
  return book.toString();
}

export const pageNames = (source: string): string[] => Book.parse(source).pages.map((p) => p.name);

/** テキストのその行（0 から）のページが、図の何番目か。図にまだなければ undefined。 */
// @trace SPEC-VSC-023
export function pageAt(source: string, text: string, line: number): number | undefined {
  const { sections } = splitText(text);
  const here = isPaged(sections) ? sections.filter((s) => s.start - 1 <= line).at(-1) : sections[0];
  return pairPages(source, text).find((p) => p.section.start === here?.start)?.page;
}

/** 図で変えたところだけを、ページごとにテキストへ取り込む。renames は、人が「シンボルの名前変更」で変えた id。 */
// @trace SPEC-PUL-010
export function pullBook(
  source: string,
  text: string,
  base?: string,
  isDraft = false,
  renames: Renames = new Map(),
): PullResult {
  const { preamble, sections } = splitText(text);
  const book = Book.parse(source);
  if (!isPaged(sections)) {
    const old = base === undefined ? undefined : firstPageOf(source, base);
    const [first, ...others] = book.pages;
    if (!first || others.length === 0) return pull(source, text, old, isDraft, renames.get(0));
    // 見出しを付けて、ほかのページも取り込む。base は最初のページだけなので、ほかは図で足したページになる
    const header = headerOf(first.name);
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const before = old === undefined ? undefined : `${header}\n${old}`;
    return pullBook(source, header + eol + text, before, isDraft, renames);
  }
  const figure = book.pages.map(entryOfPage);
  const old = base === undefined ? undefined : splitText(base).sections;
  // 見出しのない前からのテキストは、最初のページのもの
  if (old && !isPaged(old)) for (const s of old) s.name = figure[0]?.name ?? '';

  const current = sections.map(entryOf);
  const before = (old ?? []).map(entryOf);
  const toOld = matchPages(figure, before);
  const oldToText = matchPages(before, current);
  const taken = new Set(oldToText.values());
  // 前回になかったものどうしは、名前か中身が同じなら、両方で足した同じページ
  const freshPages = figure.flatMap((_, i) => (toOld.has(i) ? [] : [i]));
  const freshTexts = current.flatMap((_, i) => (taken.has(i) ? [] : [i]));
  const fresh = matchPages(
    freshPages.map((i) => figure[i] as Entry),
    freshTexts.map((i) => current[i] as Entry),
  );

  const conflicts: string[] = [];
  const synced: string[] = [];
  const result = [...sections];
  const leads = takeLeads(sections);

  // @trace SPEC-PUL-011
  // 図とテキストの両方にあるページを、図の順に並べたもの。o は前回の番号
  const common = book.pages.flatMap((_, f) => {
    const o = toOld.get(f);
    const c = old ? oldToText.get(o ?? -1) : freshTexts[fresh.get(freshPages.indexOf(f)) ?? -1];
    return c === undefined ? [] : [{ c, o: old ? (o as number) : c }];
  });
  const byText = [...common].sort((a, b) => a.c - b.c);
  if (!isSorted(common.map((p) => p.o)) && !isSorted(common.map((p) => p.c))) {
    if (isSorted(byText.map((p) => p.o))) {
      byText.forEach(({ c }, i) => {
        result[c] = sections[common[i]?.c as number] as Section;
      });
      for (const s of result.slice(0, -1)) if (s.lines.at(-1)?.trim() !== '') s.lines.push('');
    } else conflicts.push(t().bothReordered);
  }
  const remember = (name: string, body: string) => synced.push(`${headerOf(name)}\n${body}`);
  let previous: Section | undefined;
  const append = (page: Page) => {
    const found = extract(alone(page));
    restore(page, found.xml);
    const lines = found.text === '' ? [''] : found.text.split('\n');
    const section = { name: page.name, header: headerOf(page.name), lines, start: 0 };
    const at = previous ? result.indexOf(previous) + 1 : 0;
    const above = result[at - 1];
    if (above && above.lines.at(-1)?.trim() !== '') above.lines.push('');
    // 最後に足すときは、前のページとの間を空ける
    if (above && at === result.length && above.lines.length < 2) above.lines.push('');
    result.splice(at, 0, section);
    previous = section;
    remember(page.name, found.text);
  };

  book.pages.forEach((page, f) => {
    const o = toOld.get(f);
    const was = o === undefined ? undefined : (old as Section[])[o];
    const c =
      o === undefined ? freshTexts[fresh.get(freshPages.indexOf(f)) ?? -1] : oldToText.get(o);
    const mine = c === undefined ? undefined : sections[c];
    if (!mine) {
      if (was) {
        const same = pull(alone(page), bodyOf(was), bodyOf(was), true);
        if (same.text === bodyOf(was)) {
          // テキストで消したページ。保存したときの反映で、図からも消す
          remember(page.name, same.base);
          return;
        }
        conflicts.push(t().keptPage(page.name));
      }
      append(page);
      return;
    }
    const body = bodyOf(mine);
    const pulled = pull(alone(page), body, was && bodyOf(was), isDraft, renames.get(c as number));
    restore(page, pulled.xml);
    if (pulled.text !== body) mine.lines = pulled.text.split(/\r?\n/);
    conflicts.push(...pulled.conflicts.map((m) => `${page.name}: ${m}`));
    if (was && page.name.trim() !== was.name?.trim() && page.name.trim() !== mine.name?.trim()) {
      if (mine.name === was.name) {
        mine.name = page.name;
        mine.header = headerOf(page.name);
      } else conflicts.push(t().bothRenamed(page.name));
    }
    remember(page.name, pulled.base);
    previous = mine;
  });

  // 図で消したページ
  const onFigure = new Set(toOld.values());
  before.forEach((was, o) => {
    const mine = sections[oldToText.get(o) ?? -1];
    if (onFigure.has(o) || !mine) return;
    if (format(entryOf(mine).diagram) === format(was.diagram)) {
      result.splice(result.indexOf(mine), 1);
    } else conflicts.push(t().keptChanged(mine.name ?? ''));
  });

  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = [
    ...preamble,
    ...result.flatMap((s) => [...(leads.get(s) ?? []), s.header, ...s.lines]),
  ];
  return { text: lines.join(eol), xml: book.toString(), base: synced.join('\n'), conflicts };
}

/**
 * テキストで変えたところだけを、ページごとに図へ書き込む。base は、図の今の内容にそろえたもの。
 * isPushing なら、伸びたクラスや表に重なるようになった図形を下にずらす。
 */
// @trace SPEC-PAT-028 SPEC-PAT-029
export function patchBook(
  source: string,
  text: string,
  base?: string,
  isPushing = false,
): PatchResult {
  const { sections } = splitText(text);
  if (!isPaged(sections)) {
    const old = base === undefined ? undefined : firstPageOf(source, base);
    return onFirstPage(source, (file) =>
      patch(
        file,
        parse(text).diagram,
        old === undefined ? undefined : parse(old).diagram,
        isPushing,
      ),
    );
  }
  const book = Book.parse(source);
  const pages = [...book.pages];
  const figure = pages.map(entryOfPage);
  const next = sections.map(entryOf);
  const old = base === undefined || pages.length === 0 ? [] : splitText(base).sections;
  if (!isPaged(old)) for (const s of old) s.name = figure[0]?.name ?? '';
  const before = old.map(entryOf);
  const toOld = matchPages(next, before);
  const oldToPage = matchPages(before, figure);
  const free = pages.flatMap((_, i) => ([...oldToPage.values()].includes(i) ? [] : [i]));
  const added = next.flatMap((_, i) => (toOld.has(i) ? [] : [i]));
  const direct = matchPages(
    added.map((i) => next[i] as Entry),
    free.map((i) => figure[i] as Entry),
  );

  const warnings: string[] = [];
  let changed = false;
  let pushed = 0;
  let previous: Page | undefined;
  const written: Page[] = [];
  next.forEach((section, i) => {
    const { name } = section;
    const o = toOld.get(i);
    const at = o === undefined ? free[direct.get(added.indexOf(i)) ?? -1] : oldToPage.get(o);
    const page = at === undefined ? undefined : pages[at];
    if (!page) {
      const made = patch('', section.diagram);
      const index = previous ? book.pages.indexOf(previous) + 1 : 0;
      previous = book.insert(index, name, made.xml || EMPTY);
      written.push(previous);
      warnings.push(...made.warnings.map((m) => `${name}: ${m}`));
      changed = true;
      return;
    }
    const was = o === undefined ? undefined : before[o];
    // 変えていないページは、読みもしない
    if (!was || format(was.diagram) !== format(section.diagram)) {
      const patched = patch(alone(page), section.diagram, was?.diagram, isPushing);
      pushed += patched.pushed;
      restore(page, patched.xml);
      warnings.push(...patched.warnings.map((m) => `${name}: ${m}`));
      changed ||= patched.changed;
    }
    if (was && name.trim() !== was.name.trim() && name.trim() !== page.name.trim()) {
      rename(page, name);
      changed = true;
    }
    previous = page;
    written.push(page);
  });

  // base は図の順なので、base と順が違えば、人がテキストで並べ替えたところ
  if (!isSorted(next.flatMap((_, i) => toOld.get(i) ?? []))) {
    book.arrange(written);
    changed = true;
  }

  const kept = new Set(toOld.values());
  for (const [o, p] of oldToPage) {
    if (kept.has(o)) continue;
    const page = pages[p] as Page;
    if (readDiagram(DrawioFile.parse(alone(page))).hidden > 0) {
      warnings.push(t().pageHasMore(page.name));
      continue;
    }
    book.remove(page);
    changed = true;
  }
  return { xml: changed ? book.toString() : source, changed, warnings, pushed };
}
