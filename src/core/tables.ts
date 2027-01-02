import { reuse, stack } from './classes';
import type { Cell, DrawioFile, Rect } from './drawio';
import { textWidth } from './formatter';
import { labelToText, replaceLabel, tidy } from './label';
import { header, wrappedLines } from './layout';
import { type DiagramNode, SEPARATOR } from './model';
import { colorsOf, styleValue, withStyles } from './style';

const FRAME =
  'shape=table;startSize=30;container=1;collapsible=1;childLayout=tableLayout;fixedRows=1;rowLines=0;fontStyle=1;align=center;resizeLast=1;html=1;whiteSpace=wrap;';
const ROW =
  'shape=tableRow;horizontal=0;startSize=0;swimlaneHead=0;swimlaneBody=0;fillColor=none;collapsible=0;dropTarget=0;points=[[0,0.5],[1,0.5]];portConstraint=eastwest;top=0;left=0;right=0;bottom=0;html=1;';
const CELL =
  'shape=partialRectangle;connectable=0;fillColor=none;top=0;left=0;bottom=0;right=0;overflow=hidden;html=1;whiteSpace=wrap;';
const NAME = `${CELL}align=left;spacingLeft=6;`;

const TITLE_HEIGHT = 30;
const ROW_HEIGHT = 30;
const LINE = 16;
const MARK_WIDTH = 30;
const MIN_WIDTH = 180;
const MAX_WIDTH = 360;
/** 名前より後ろの欄の幅。 */
const [MIN_CELL, MAX_CELL] = [60, 240];
/** Draw.io で行を足したすぐ後の、まだ名前のない列。 */
const UNNAMED = '_';

const KEY = '(?:PK|FK|UK|AK|UQ|NN|IX)\\d*';
const KEYS = `${KEY}(?:(?:\\s*[,/]\\s*|\\s+)${KEY})*`;
const COLUMN = new RegExp(`^(${KEYS})\\s+(\\S.*)$`, 's');
const ONLY_KEYS = new RegExp(`^(?:${KEYS})?$`);

/** 表の 1 行。印（PK・FK1 など）と、名前と、型や説明などの続きの欄。 */
interface Column {
  mark: string;
  name: string;
  rest: string[];
}

const BAR = new RegExp(SEPARATOR, 'g');
const WRITTEN_BAR = /(?<=^| )\\\|(?= |$)/g;
const escapeBar = (cell: string) => cell.replace(BAR, '\\|');
const unescapeBar = (cell: string) => cell.replace(WRITTEN_BAR, '|');
const readCell = (written: string) => (written === UNNAMED ? '' : unescapeBar(written));
const writeCell = (cell: string) => escapeBar(cell) || UNNAMED;

/** 「PK id | int」を、印と名前と、続きの欄に分ける。印とみなすのは、キーや制約の決まった略号だけ。 */
// @trace SPEC-DSL-017 SPEC-DSL-027
export function splitColumn(text: string): Column {
  const [head = '', ...rest] = text.split(SEPARATOR).map((cell) => cell.trim());
  const [, mark = '', name = head] = COLUMN.exec(head) ?? [];
  return { mark, name: readCell(name), rest: rest.map(readCell) };
}

/** 終わりに続く空の欄は書かない。 */
function joinColumn({ mark, name, rest }: Column): string {
  const last = rest.findLastIndex((cell) => cell !== '');
  const cells = [name, ...rest.slice(0, last + 1)].map(writeCell);
  return `${mark && `${mark} `}${cells.join(' | ')}`;
}
/** 空の欄や空白の書き方をそろえる。 */
export const tidyColumn = (text: string) => joinColumn(splitColumn(text));

/** 表の行の中で、名前が始まるところ。 */
export function nameStart(row: string): number {
  const head = (row.split(SEPARATOR)[0] ?? '').trimEnd();
  return head.length - (COLUMN.exec(head)?.[2] ?? head).length;
}

/**
 * 前回のテキストが分からないとき、欄の中の | を、欄の区切りと取り違えない。
 * 0.42 までのテキストは「type: string | null」と書いていて、図の 1 つの欄に入っている。
 */
// @trace SPEC-PAT-053
export function keepBars(now: string[], next: string[]): string[] {
  const old = new Map(now.map((member) => [unescapeBar(member), member]));
  return next.map((member) => old.get(member) ?? member);
}

const isKey = ({ mark }: Column) => mark.includes('PK');

/** 行の欄に入れる文字。印の欄がない表では、印も名前と一緒に書く。 */
function textsOf({ mark, name, rest }: Column, hasMarks: boolean): string[] {
  if (hasMarks) return [mark, name, ...rest];
  return [mark ? `${mark} ${name || UNNAMED}` : name, ...rest];
}

const textOf = (cell: Cell) => tidy(labelToText(cell.label, cell.isHtml));
const titleHeight = (label: string) => TITLE_HEIGHT + LINE * (label.split('\n').length - 1);
const markWidth = (mark: string) =>
  Math.max(MARK_WIDTH, Math.ceil((textWidth(mark) * 7 + 6) / 10) * 10);
/** 印の欄は折り返さない。 */
const rowHeight = (texts: string[], widths: number[], hasMarks: boolean) =>
  ROW_HEIGHT +
  LINE *
    (Math.max(
      ...texts.map((text, i) =>
        hasMarks && i === 0 ? text.split('\n').length : wrappedLines(text, widths[i] ?? MIN_CELL),
      ),
    ) -
      1);
const longestOf = (texts: string[]) =>
  Math.max(0, ...texts.flatMap((text) => text.split('\n').map(textWidth)));
const fit = (texts: string[]) => Math.ceil((longestOf(texts) * 7 + 24) / 10) * 10;
/** 続きの欄の、文字が入る幅。 */
const cellWidth = (texts: string[]) => Math.min(MAX_CELL, Math.max(MIN_CELL, fit(texts)));

/** 印だけを書いた、左の欄があるか。 */
const hasMarkCells = (rows: string[][]) => rows.every(([mark = '']) => ONLY_KEYS.test(mark));

/** 見出しの下に、同じ数の欄を持つ行を並べた図形なら、その行を返す。 */
// @trace SPEC-EXT-016 SPEC-EXT-026
export function readColumns(
  cell: Cell,
  childrenOf: (cell: Cell) => Cell[],
): { rows: Cell[]; cells: Cell[]; members: string[] } | undefined {
  const { style } = cell;
  if (styleValue(style, 'shape') !== 'table' || Number(styleValue(style, 'startSize') ?? 0) <= 0)
    return undefined;
  // 同じ表の列どうしをつなぐ線は、表の中に入っている
  const rows = childrenOf(cell).filter((c) => !c.isEdge);
  const table = rows.map(childrenOf);
  const size = table[0]?.length ?? 2;
  for (const [i, row] of rows.entries()) {
    const cells = table[i] as Cell[];
    // 畳んだ図形からの矢印が列につながっていると、Draw.io はその行だけを隠す。隠れた行も列として読む
    if (styleValue(row.style, 'shape') !== 'tableRow' || row.label !== '') return undefined;
    // 欄の数がそろわない表は、どの欄が抜けているかをテキストに書けない
    if (cells.length < 2 || cells.length !== size) return undefined;
    for (const c of cells) {
      const isMerged = ['rowspan', 'colspan'].some((k) => Number(styleValue(c.style, k) ?? 1) > 1);
      if (!c.isVertex || !c.isVisible || isMerged || childrenOf(c).length > 0) return undefined;
    }
  }
  const texts = table.map((cells) => cells.map(textOf));
  const hasMarks = hasMarkCells(texts);
  if (!hasMarks && size === 2) return undefined;
  const members: string[] = [];
  for (const cells of texts) {
    const [mark = '', name = '', ...rest] = hasMarks ? cells : ['', ...cells];
    const text = joinColumn({ mark, name, rest });
    // テキストから同じ欄に戻せないもの、コメントや閉じかっこと紛れるものは、1 行で書けない
    const read = textsOf(splitColumn(text), hasMarks);
    if (cells.some((was, i) => was !== (read[i] ?? ''))) return undefined;
    if (/^(#|===)|^(\}|-{2,})$/.test(text)) return undefined;
    members.push(text);
  }
  return { rows, cells: table.flat(), members };
}

/** 線の端 id が、この表のどの行につながっているか。行につながっていなければ -1。 */
// @trace SPEC-EXT-022
export const rowIndex = (file: DrawioFile, rows: Cell[], id: string): number =>
  rows.findIndex((row) => row.id === id || file.cells.get(id)?.ref('parent') === row.id);

/** 行の部品の見た目。 */
interface Look {
  row: string;
  cells: string[];
}

/** 印と名前の太字と下線を外す。ほかの欄は、人が付けた見た目のまま。 */
const asPlain = ({ row, cells }: Look, hasMarks: boolean): Look => ({
  row,
  cells: cells.map((style, i) =>
    i <= Number(hasMarks) ? style.replace(/(^|;)fontStyle=\d+/, '') : style,
  ),
});
/** 主キーは、印を太字に、名前を太字と下線にする。 */
const asKey = ({ row, cells }: Look, hasMarks: boolean): Look => ({
  row,
  cells: cells.map((style, i) => {
    if (i > Number(hasMarks)) return style;
    return withStyles(style, { fontStyle: hasMarks && i === 0 ? '1' : '5' });
  }),
});

/** 部品を足す関数を作る。id は、ほかで使われていないものを付ける。 */
function adder(file: DrawioFile, frame: Cell, reserved: ReadonlyMap<string, DiagramNode>) {
  let n = 0;
  return (label: string, style: string, parent: string, rect: Omit<Rect, 'y'>): Cell => {
    let id: string;
    do id = `${frame.id}-part-${++n}`;
    while (file.cells.has(id) || reserved.has(id));
    const { value } = replaceLabel('', label, styleValue(style, 'html') === '1');
    return file.addVertex(id, value, style, parent, { ...rect, y: 0 });
  };
}

function newRow(
  add: ReturnType<typeof adder>,
  frame: Cell,
  texts: string[],
  look: Look,
  widths: number[],
  hasMarks: boolean,
): Cell {
  const height = rowHeight(texts, widths, hasMarks);
  const total = widths.reduce((sum, width) => sum + width, 0);
  const row = add('', look.row, frame.id, { x: 0, width: total, height });
  let x = 0;
  widths.forEach((width, i) => {
    add(texts[i] ?? '', look.cells[i] ?? NAME, row.id, { x, width, height });
    x += width;
  });
  return row;
}

/** 先頭に並ぶ主キーの、最後の行。その下に線を引く。 */
const lastKey = (columns: Column[]) => {
  const end = columns.findIndex((c) => !isKey(c));
  return (end < 0 ? columns.length : end) - 1;
};
const hasRule = (row: Cell) => styleValue(row.style, 'bottom') === '1';

function drawRule(rows: Cell[], columns: Column[]): void {
  const at = lastKey(columns);
  rows.forEach((row, i) => {
    if (hasRule(row) !== (i === at))
      row.style = withStyles(row.style, { bottom: i === at ? '1' : '0' });
  });
}

/** 図形の中に、パレットから置いたときと同じ部品を作る。 */
// @trace SPEC-PAT-035
export function buildTable(
  file: DrawioFile,
  cell: Cell,
  { label, members = [] }: DiagramNode,
  reserved: ReadonlyMap<string, DiagramNode>,
): void {
  const columns = members.map(splitColumn);
  const table = columns.map((c) => textsOf(c, true));
  const marks = Math.max(MARK_WIDTH, ...columns.map((c) => markWidth(c.mark)));
  const size = Math.max(2, ...table.map((texts) => texts.length));
  const widths = [marks];
  if (size === 2) {
    const wanted = marks + fit([label, ...columns.map((c) => c.name)]);
    widths.push(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, wanted)) - marks);
  } else {
    for (let i = 1; i < size; i++) widths.push(cellWidth(table.map((texts) => texts[i] ?? '')));
    // 名前が長ければ、最後の欄を広げる
    const more = Math.min(MAX_WIDTH, fit([label])) - widths.reduce((sum, w) => sum + w, 0);
    widths.push((widths.pop() as number) + Math.max(0, more));
  }
  const width = widths.reduce((sum, w) => sum + w, 0);
  cell.label = replaceLabel('', label, true).value;
  const startSize = String(titleHeight(label));
  cell.style = withStyles(FRAME, { startSize, ...colorsOf(cell.style) });
  cell.rect = { ...cell.rect, width };
  const look: Look = { row: ROW, cells: widths.map((_, i) => (i === 0 ? CELL : NAME)) };
  const add = adder(file, cell, reserved);
  const rows = columns.map((c, i) =>
    newRow(add, cell, table[i] as string[], isKey(c) ? asKey(look, true) : look, widths, true),
  );
  drawRule(rows, columns);
  stack(cell, rows, 0);
}

/** 表の名前と列を書き換える。変わらない行には触らない。行を動かしたら true。 */
// @trace SPEC-PAT-035
export function updateTable(
  file: DrawioFile,
  frame: Cell,
  now: { rows: Cell[]; members: string[] },
  next: { label: string | undefined; members: string[] },
  reserved: ReadonlyMap<string, DiagramNode>,
  setLabel: (cell: Cell, text: string) => boolean,
): boolean {
  const { rows } = now;
  const before = now.members.map(splitColumn);
  const after = next.members.map(splitColumn);
  const cellsOf = (row: Cell) => file.children(row.id);
  const height = rows.reduce((sum, r) => sum + r.rect.height, 0);
  const slack = rows.length > 0 ? Math.max(0, frame.rect.height - header(frame) - height) : 0;
  const isRuled = rows.every((row, i) => hasRule(row) === (i === lastKey(before)));
  let isMoved = false;

  const size = titleHeight(labelToText(frame.label, frame.isHtml));
  if (next.label !== undefined && setLabel(frame, next.label)) {
    const fitted = titleHeight(next.label);
    if (fitted !== size && header(frame) === size) {
      frame.style = withStyles(frame.style, { startSize: String(fitted) });
      isMoved = true;
    }
  }
  if (now.members.join('\0') === next.members.join('\0')) {
    if (isMoved) stack(frame, rows, slack);
    return isMoved;
  }

  const hasMarks = hasMarkCells(rows.map((row) => cellsOf(row).map(textOf)));
  const add = adder(file, frame, reserved);
  const texts = after.map((c) => textsOf(c, hasMarks));
  const widths = rows[0]
    ? cellsOf(rows[0]).map((c) => c.rect.width)
    : [MARK_WIDTH, frame.rect.width - MARK_WIDTH];
  // 今より多くの欄を書いた行があれば、表のすべての行に欄を足す
  const [count, old] = [Math.max(...texts.map((t) => t.length)), widths.length];
  for (let i = old; i < count; i++) {
    const width = cellWidth(texts.map((t) => t[i] ?? ''));
    widths.push(width);
    for (const row of rows) {
      const last = cellsOf(row).at(-1) as Cell;
      const style = i === Number(hasMarks) + 1 ? NAME : last.style;
      const x = last.rect.x + last.rect.width;
      add('', style, row.id, { x, width, height: row.rect.height });
      row.rect = { ...row.rect, width: row.rect.width + width };
    }
    // 折りたたんだ表は、開いたときに Draw.io が合わせる
    if (!frame.isCollapsed) frame.rect = { ...frame.rect, width: frame.rect.width + width };
    isMoved = true;
  }

  /** 足す行の見た目。同じ種類の行があれば、それに合わせる。 */
  const sample = (key: boolean): Look => {
    const same = rows.findLast((_, i) => isKey(before[i] as Column) === key);
    const found = same ?? rows.at(-1);
    const look = found
      ? { row: found.style, cells: cellsOf(found).map((c) => c.style) }
      : { row: ROW, cells: widths.map((_, i) => (i === 0 ? CELL : NAME)) };
    if (key && same) return look;
    const base = asPlain(look, hasMarks);
    return key ? asKey(base, hasMarks) : base;
  };
  const looks = { key: sample(true), other: sample(false) };

  const kept = reuse(rows, now.members, next.members);
  let marks = widths[0] as number;
  const list = after.map((column, i) => {
    const row = kept[i];
    const was = row && (before[rows.indexOf(row)] as Column);
    if (was && joinColumn(was) === joinColumn(column)) return row;
    if (hasMarks) marks = Math.max(marks, markWidth(column.mark));
    const written = texts[i] as string[];
    if (!row || !was) {
      isMoved = true;
      const look = isKey(column) ? looks.key : looks.other;
      return newRow(add, frame, written, look, widths, hasMarks);
    }
    const cells = cellsOf(row);
    const past = textsOf(was, hasMarks);
    cells.forEach((cell, n) => {
      const text = written[n] ?? '';
      if (text !== (past[n] ?? '')) setLabel(cell, text);
    });
    if (isKey(was) !== isKey(column)) {
      const base = asPlain({ row: row.style, cells: cells.map((c) => c.style) }, hasMarks);
      const look = isKey(column) ? asKey(base, hasMarks) : base;
      cells.forEach((cell, n) => {
        const style = look.cells[n] as string;
        if (cell.style !== style) cell.style = style;
      });
      isMoved = true;
    }
    const fitted = rowHeight(written, widths, hasMarks);
    if (fitted > row.rect.height && fitted > rowHeight(past, widths, hasMarks)) {
      for (const c of [row, ...cells]) c.rect = { ...c.rect, height: fitted };
      isMoved = true;
    }
    return row;
  });
  for (const row of rows) {
    if (list.includes(row)) continue;
    file.remove(row);
    isMoved = true;
  }
  if (file.moveInOrder(list)) isMoved = true;
  if (isRuled) {
    const rules = list.map(hasRule).join();
    drawRule(list, after);
    if (rules !== list.map(hasRule).join()) isMoved = true;
  } else {
    // 足した行に、手本にした行の線を写さない
    for (const row of list) {
      if (!rows.includes(row) && hasRule(row)) row.style = withStyles(row.style, { bottom: '0' });
    }
  }
  const more = marks - (widths[0] as number);
  if (more > 0) {
    widen(frame, list, more, cellsOf);
    isMoved = true;
  }
  if (isMoved) stack(frame, list, slack);
  return isMoved;
}

/** 印の欄を広げ、その分だけ表も広げる。 */
function widen(frame: Cell, rows: Cell[], more: number, cellsOf: (row: Cell) => Cell[]): void {
  for (const row of rows) {
    row.rect = { ...row.rect, width: row.rect.width + more };
    cellsOf(row).forEach((cell, i) => {
      const { rect } = cell;
      cell.rect = i === 0 ? { ...rect, width: rect.width + more } : { ...rect, x: rect.x + more };
    });
  }
  // 折りたたんだ表は、開いたときに Draw.io が合わせる
  if (!frame.isCollapsed) frame.rect = { ...frame.rect, width: frame.rect.width + more };
}
