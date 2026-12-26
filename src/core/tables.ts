import { reuse, stack } from './classes';
import type { Cell, DrawioFile } from './drawio';
import { textWidth } from './formatter';
import { labelToText, replaceLabel, tidy } from './label';
import { header, wrappedLines } from './layout';
import type { DiagramNode } from './model';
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
/** Draw.io で行を足したすぐ後の、まだ名前のない列。 */
const UNNAMED = '_';

const KEY = '(?:PK|FK|UK|AK|UQ|NN|IX)\\d*';
const COLUMN = new RegExp(`^(${KEY}(?:(?:\\s*[,/]\\s*|\\s+)${KEY})*)\\s+(\\S.*)$`, 's');

/** 表の 1 行。左の欄の印（PK・FK1 など）と、右の欄の名前。 */
interface Column {
  mark: string;
  name: string;
}

/** 「PK id」を印と名前に分ける。印とみなすのは、キーや制約の決まった略号だけ。 */
// @trace SPEC-DSL-017
export function splitColumn(text: string): Column {
  const [, mark = '', name = text] = COLUMN.exec(text) ?? [];
  return { mark, name: name === UNNAMED ? '' : name };
}

const joinColumn = ({ mark, name }: Column) => `${mark && `${mark} `}${name || UNNAMED}`;
const isKey = ({ mark }: Column) => mark.includes('PK');

const textOf = (cell: Cell) => tidy(labelToText(cell.label, cell.isHtml));
const titleHeight = (label: string) => TITLE_HEIGHT + LINE * (label.split('\n').length - 1);
const markWidth = (mark: string) =>
  Math.max(MARK_WIDTH, Math.ceil((textWidth(mark) * 7 + 6) / 10) * 10);
const rowHeight = ({ mark, name }: Column, width: number) =>
  ROW_HEIGHT + LINE * (Math.max(wrappedLines(name, width), mark.split('\n').length) - 1);

/** パレットの表と同じ、見出しの下に「印と名前」の行を並べた図形なら、その行を返す。 */
// @trace SPEC-EXT-016
export function readColumns(
  cell: Cell,
  childrenOf: (cell: Cell) => Cell[],
): { rows: Cell[]; cells: Cell[]; members: string[] } | undefined {
  const { style } = cell;
  if (styleValue(style, 'shape') !== 'table' || Number(styleValue(style, 'startSize') ?? 0) <= 0)
    return undefined;
  // 同じ表の列どうしをつなぐ線は、表の中に入っている
  const rows = childrenOf(cell).filter((c) => !c.isEdge);
  const cells: Cell[] = [];
  const members: string[] = [];
  for (const row of rows) {
    const [mark, name, ...rest] = childrenOf(row);
    // 畳んだ図形からの矢印が列につながっていると、Draw.io はその行だけを隠す。隠れた行も列として読む
    if (styleValue(row.style, 'shape') !== 'tableRow' || row.label !== '') return undefined;
    if (!mark || !name || rest.length > 0) return undefined;
    for (const c of [mark, name]) {
      const isMerged = ['rowspan', 'colspan'].some((k) => Number(styleValue(c.style, k) ?? 1) > 1);
      if (!c.isVertex || !c.isVisible || isMerged || childrenOf(c).length > 0) return undefined;
    }
    const column = { mark: textOf(mark), name: textOf(name) };
    const text = joinColumn(column);
    const read = splitColumn(text);
    // テキストから同じ欄に戻せないもの、コメントや閉じかっこと紛れるものは、1 行で書けない
    if (read.mark !== column.mark || read.name !== column.name) return undefined;
    if (/^(#|===)|^(\}|-{2,})$/.test(text)) return undefined;
    cells.push(mark, name);
    members.push(text);
  }
  return { rows, cells, members };
}

/** 線の端 id が、この表のどの行につながっているか。行につながっていなければ -1。 */
// @trace SPEC-EXT-022
export const rowIndex = (file: DrawioFile, rows: Cell[], id: string): number =>
  rows.findIndex((row) => row.id === id || file.cells.get(id)?.ref('parent') === row.id);

/** 行の部品の見た目。 */
interface Look {
  row: string;
  mark: string;
  name: string;
}

const plain = (style: string) => style.replace(/(^|;)fontStyle=\d+/, '');
/** 主キーは、印を太字に、名前を太字と下線にする。 */
const asKey = ({ row, mark, name }: Look): Look => ({
  row,
  mark: withStyles(mark, { fontStyle: '1' }),
  name: withStyles(name, { fontStyle: '5' }),
});

function newRow(
  file: DrawioFile,
  frame: Cell,
  column: Column,
  look: Look,
  widths: [number, number],
  reserved: ReadonlyMap<string, DiagramNode>,
): Cell {
  let n = 0;
  const add = (label: string, style: string, parent: string, x: number, width: number) => {
    let id: string;
    do id = `${frame.id}-part-${++n}`;
    while (file.cells.has(id) || reserved.has(id));
    const { value } = replaceLabel('', label, styleValue(style, 'html') === '1');
    const height = rowHeight(column, widths[1]);
    return file.addVertex(id, value, style, parent, { x, y: 0, width, height });
  };
  const row = add('', look.row, frame.id, 0, widths[0] + widths[1]);
  add(column.mark, look.mark, row.id, 0, widths[0]);
  add(column.name, look.name, row.id, widths[0], widths[1]);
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
  const longest = Math.max(
    ...[label, ...columns.map((c) => c.name)].flatMap((l) => l.split('\n').map(textWidth)),
  );
  const marks = Math.max(MARK_WIDTH, ...columns.map((c) => markWidth(c.mark)));
  const wanted = marks + Math.ceil((longest * 7 + 24) / 10) * 10;
  const width = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, wanted));
  cell.label = replaceLabel('', label, true).value;
  const startSize = String(titleHeight(label));
  cell.style = withStyles(FRAME, { startSize, ...colorsOf(cell.style) });
  cell.rect = { ...cell.rect, width };
  const look: Look = { row: ROW, mark: CELL, name: NAME };
  const rows = columns.map((c) =>
    newRow(file, cell, c, isKey(c) ? asKey(look) : look, [marks, width - marks], reserved),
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
  const cellsOf = (row: Cell) => file.children(row.id) as [Cell, Cell];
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

  const lookOf = (row: Cell): Look => {
    const [mark, name] = cellsOf(row);
    return { row: row.style, mark: mark.style, name: name.style };
  };
  /** 足す行の見た目。同じ種類の行があれば、それに合わせる。 */
  const sample = (key: boolean): Look => {
    const same = rows.findLast((_, i) => isKey(before[i] as Column) === key);
    const found = same ?? rows.at(-1);
    const look = found ? lookOf(found) : { row: ROW, mark: CELL, name: NAME };
    if (key && same) return look;
    const base = { row: look.row, mark: plain(look.mark), name: plain(look.name) };
    return key ? asKey(base) : base;
  };
  const looks = { key: sample(true), other: sample(false) };
  const widths = rows[0]
    ? (cellsOf(rows[0]).map((c) => c.rect.width) as [number, number])
    : ([MARK_WIDTH, frame.rect.width - MARK_WIDTH] as [number, number]);

  const kept = reuse(rows, now.members, next.members);
  let marks = widths[0];
  const list = after.map((column, i) => {
    const row = kept[i];
    const was = row && (before[rows.indexOf(row)] as Column);
    if (row && joinColumn(was as Column) === joinColumn(column)) return row;
    marks = Math.max(marks, markWidth(column.mark));
    if (!row || !was) {
      isMoved = true;
      return newRow(file, frame, column, isKey(column) ? looks.key : looks.other, widths, reserved);
    }
    const [mark, name] = cellsOf(row);
    if (was.mark !== column.mark) setLabel(mark, column.mark);
    if (was.name !== column.name) setLabel(name, column.name);
    if (isKey(was) !== isKey(column)) {
      const base = { row: row.style, mark: plain(mark.style), name: plain(name.style) };
      const look = isKey(column) ? asKey(base) : base;
      mark.style = look.mark;
      name.style = look.name;
      isMoved = true;
    }
    const fitted = rowHeight(column, widths[1]);
    if (fitted > row.rect.height && fitted > rowHeight(was, widths[1])) {
      for (const c of [row, mark, name]) c.rect = { ...c.rect, height: fitted };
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
  if (marks > widths[0]) {
    widen(frame, list, marks - widths[0], cellsOf);
    isMoved = true;
  }
  if (isMoved) stack(frame, list, slack);
  return isMoved;
}

/** 印の欄を広げ、その分だけ表も広げる。 */
function widen(
  frame: Cell,
  rows: Cell[],
  more: number,
  cellsOf: (row: Cell) => [Cell, Cell],
): void {
  for (const row of rows) {
    const [mark, name] = cellsOf(row);
    row.rect = { ...row.rect, width: row.rect.width + more };
    mark.rect = { ...mark.rect, width: mark.rect.width + more };
    name.rect = { ...name.rect, x: name.rect.x + more };
  }
  // 折りたたんだ表は、開いたときに Draw.io が合わせる
  if (!frame.isCollapsed) frame.rect = { ...frame.rect, width: frame.rect.width + more };
}
