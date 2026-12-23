import type { Cell, DrawioFile } from './drawio';
import { escapeLabel, textWidth } from './formatter';
import { labelToText, replaceLabel, tidy } from './label';
import { header, wrappedLines } from './layout';
import { type LineEdit, lineEdits } from './lines';
import { DIVIDER, type DiagramNode } from './model';
import { colorsOf, hasFlag, styleValue, withStyles } from './style';

const FRAME =
  'swimlane;fontStyle=1;align=center;verticalAlign=top;childLayout=stackLayout;horizontal=1;startSize=26;horizontalStack=0;resizeParent=1;resizeParentMax=0;resizeLast=0;collapsible=1;marginBottom=0;whiteSpace=wrap;html=1;';
const ROW =
  'text;strokeColor=none;fillColor=none;align=left;verticalAlign=top;spacingLeft=4;spacingRight=4;overflow=hidden;rotatable=0;points=[[0,0.5],[1,0.5]];portConstraint=eastwest;whiteSpace=wrap;html=1;';
const RULE =
  'line;strokeWidth=1;fillColor=none;align=left;verticalAlign=middle;spacingTop=-1;spacingLeft=3;spacingRight=3;rotatable=0;labelPosition=right;points=[];portConstraint=eastwest;strokeColor=inherit;';

const ROW_HEIGHT = 26;
const RULE_HEIGHT = 8;
const LINE = 16;
const MIN_WIDTH = 160;
const MAX_WIDTH = 320;
/** 行が 1 つもないときの高さ。 */
const EMPTY_HEIGHT = 60;

const textOf = (cell: Cell) => labelToText(cell.label, cell.isHtml);
/** 名前の欄の高さ。「<<interface>>」を上に書いた 2 行の名前なら、その分だけ高い。 */
const headerSize = (label: string) => ROW_HEIGHT + LINE * (label.split('\n').length - 1);
const rowHeight = (text: string, width: number) =>
  text === DIVIDER ? RULE_HEIGHT : ROW_HEIGHT + LINE * (wrappedLines(text, width) - 1);

/** テキストの 1 行として書けるか。区切りや閉じかっこ、ページの見出しと紛れるものは書けない。 */
const isWritable = (text: string) =>
  text !== '' && !/^(\}|-{2,})$/.test(text) && !text.startsWith('===');

/** パレットのクラスと同じ、名前の付いた枠に行を積み重ねた図形なら、その行を返す。 */
// @trace SPEC-EXT-014
export function readMembers(cell: Cell, parts: Cell[]): string[] | undefined {
  const { style } = cell;
  if (!hasFlag(style, 'swimlane') || styleValue(style, 'horizontalStack') === '1') return undefined;
  const members: string[] = [];
  for (const part of parts) {
    const text = tidy(textOf(part));
    if (hasFlag(part.style, 'line') && text === '') members.push(DIVIDER);
    else if (hasFlag(part.style, 'text') && isWritable(text)) members.push(text);
    else return undefined;
  }
  // 区切りがなければ、名前の欄の高さで、一覧（List）や状態と見分ける
  const sizes = [ROW_HEIGHT, headerSize(textOf(cell))].map(String);
  const isClass = members.includes(DIVIDER) || sizes.includes(styleValue(style, 'startSize') ?? '');
  return isClass ? members : undefined;
}

function newRow(
  file: DrawioFile,
  frame: Cell,
  text: string,
  style: string,
  width: number,
  reserved: ReadonlyMap<string, DiagramNode>,
): Cell {
  let n = 1;
  while (file.cells.has(`${frame.id}-part-${n}`) || reserved.has(`${frame.id}-part-${n}`)) n++;
  const isHtml = styleValue(style, 'html') === '1';
  const value = text === DIVIDER ? '' : replaceLabel('', text, isHtml).value;
  const rect = { x: 0, y: 0, width, height: rowHeight(text, width) };
  return file.addVertex(`${frame.id}-part-${n}`, value, style, frame.id, rect);
}

/** 行を上から積み重ね、枠の高さを合わせる。slack は、枠の下に残す空き。 */
function stack(frame: Cell, rows: Cell[], slack: number): void {
  let y = header(frame);
  for (const row of rows) {
    if (row.rect.y !== y) row.rect = { ...row.rect, y };
    y += row.rect.height;
  }
  // 折りたたんだ枠は、開いたときに Draw.io が合わせる
  if (frame.isCollapsed) return;
  const height = rows.length > 0 ? y + slack : Math.max(EMPTY_HEIGHT, y);
  if (frame.rect.height !== height) frame.rect = { ...frame.rect, height };
}

/** 図形の中に、パレットから置いたときと同じ部品を作る。 */
// @trace SPEC-PAT-032
export function buildClass(
  file: DrawioFile,
  cell: Cell,
  { label, members = [] }: DiagramNode,
  reserved: ReadonlyMap<string, DiagramNode>,
): void {
  const longest = Math.max(...[label, ...members].flatMap((l) => l.split('\n').map(textWidth)));
  const width = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.ceil((longest * 7 + 24) / 10) * 10));
  const startSize = String(headerSize(label));
  cell.label = replaceLabel('', label, true).value;
  cell.style = withStyles(FRAME, { startSize, ...colorsOf(cell.style) });
  cell.rect = { ...cell.rect, width };
  const rows = members.map((text) =>
    newRow(file, cell, text, text === DIVIDER ? RULE : ROW, width, reserved),
  );
  stack(cell, rows, 0);
}

/**
 * 今の行を、新しい行に割り当てる（新しい行と同じ順。なければ undefined）。
 * 同じ文字の行はそのまま使い、同じ場所で文字だけが変わった行は書き換えて使うと、下線などの見た目が残る。
 */
function reuse(rows: Cell[], before: string[], after: string[]): (Cell | undefined)[] {
  const rest = new Set(rows.keys());
  const found = after.map((text) => {
    const at = [...rest].find((i) => before[i] === text);
    if (at !== undefined) rest.delete(at);
    return at;
  });
  const kept = new Set(found.filter((at) => at !== undefined));
  const above = (at: number) => [...Array(at).keys()].reverse().find((i) => kept.has(i));
  let last: number | undefined;
  return after.map((text, i) => {
    let at = found[i];
    if (at !== undefined) last = at;
    else if (text !== DIVIDER) {
      at = [...rest].find((j) => before[j] !== DIVIDER && above(j) === last);
      if (at !== undefined) rest.delete(at);
    }
    return at === undefined ? undefined : rows[at];
  });
}

/** クラスの名前と行を書き換える。変わらない行には触らない。行を動かしたら true。 */
// @trace SPEC-PAT-032
export function updateClass(
  file: DrawioFile,
  frame: Cell,
  now: { parts: Cell[]; members: string[] },
  next: { label: string | undefined; members: string[] },
  reserved: ReadonlyMap<string, DiagramNode>,
  setLabel: (cell: Cell, text: string) => boolean,
): boolean {
  const height = (rows: Cell[]) => rows.reduce((sum, r) => sum + r.rect.height, 0);
  const { parts } = now;
  const slack =
    parts.length > 0 ? Math.max(0, frame.rect.height - header(frame) - height(parts)) : 0;
  const size = headerSize(textOf(frame));
  let isMoved = false;
  if (next.label !== undefined && setLabel(frame, next.label)) {
    const fitted = headerSize(next.label);
    if (fitted !== size && header(frame) === size) {
      frame.style = withStyles(frame.style, { startSize: String(fitted) });
      isMoved = true;
    }
  }

  const { width } = frame.rect;
  const sample = (isRule: boolean) => {
    const style = parts.find((_, i) => (now.members[i] === DIVIDER) === isRule)?.style;
    // 下線（static）や斜体（abstract）は、その行だけのもの
    return style?.replace(/(^|;)fontStyle=\d+/, '') ?? (isRule ? RULE : ROW);
  };
  const styles = { row: sample(false), rule: sample(true) };
  const kept = reuse(parts, now.members, next.members);
  const rows = next.members.map((text, i) => {
    const row = kept[i];
    if (!row) {
      isMoved = true;
      return newRow(
        file,
        frame,
        text,
        text === DIVIDER ? styles.rule : styles.row,
        width,
        reserved,
      );
    }
    const isSame = now.members[parts.indexOf(row)] === text;
    if (!isSame && setLabel(row, text) && rowHeight(text, width) > row.rect.height) {
      row.rect = { ...row.rect, height: rowHeight(text, width) };
      isMoved = true;
    }
    return row;
  });
  for (const part of parts) {
    if (rows.includes(part)) continue;
    file.remove(part);
    isMoved = true;
  }
  // Draw.io は、ファイルに書かれている順に積み重ねる
  for (let i = rows.length - 2; i >= 0; i--) {
    const [row, below] = [rows[i] as Cell, rows[i + 1] as Cell];
    const order = file.inOrder();
    if (order.indexOf(row) < order.indexOf(below)) continue;
    file.moveBefore(row, below);
    isMoved = true;
  }
  if (isMoved) stack(frame, rows, slack);
  return isMoved;
}

/** 前回からの行の変更を、テキストと図の両方から合わせる。同じところを変えていたら undefined。 */
// @trace SPEC-PUL-013
export function mergeMembers(
  base: string[],
  mine: string[],
  theirs: string[],
): string[] | undefined {
  // 行がないときも行数が合うよう、先頭に空の行を置く
  const lines = (list: string[]) => ['', ...list.map(escapeLabel)].join('\n');
  const edits = (list: string[]) => lineEdits(lines(base), lines(list));
  const all: LineEdit[] = edits(mine);
  const same = (a: LineEdit, b: LineEdit) =>
    a.start === b.start && a.end === b.end && a.lines.join('\n') === b.lines.join('\n');
  const isInsertion = (e: LineEdit) => e.start === e.end;
  for (const edit of edits(theirs)) {
    if (all.some((e) => same(e, edit))) continue;
    if (all.some((e) => e.start < edit.end && edit.start < e.end)) return undefined;
    const there = all.find((e) => e.start === edit.start && isInsertion(e) && isInsertion(edit));
    if (there) there.lines.push(...edit.lines.filter((l) => !there.lines.includes(l)));
    else all.push(edit);
  }
  all.sort((a, b) => b.start - a.start || b.end - a.end);
  const merged = lines(base).split('\n');
  for (const { start, end, lines } of all) merged.splice(start, end - start, ...lines);
  const names = new Map([...base, ...mine, ...theirs].map((m) => [escapeLabel(m), m]));
  const result = merged.slice(1).map((l) => names.get(l) as string);
  // 両方で違う場所に移した行は、2 つに増えてしまう
  const count = (list: string[], member: string) => list.filter((m) => m === member).length;
  const isDoubled = result.some(
    (m) => count(result, m) > Math.max(count(mine, m), count(theirs, m)),
  );
  return isDoubled ? undefined : result;
}
