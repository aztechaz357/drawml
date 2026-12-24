import { buildClass, readMembers } from './classes';
import type { Cell, DrawioFile } from './drawio';
import { textWidth } from './formatter';
import { labelToText, replaceLabel } from './label';
import { wrappedLines } from './layout';
import { CARDS, type CardShape, type Diagram, type DiagramNode, type Shape, SYSML } from './model';
import { colorsOf, hasFlag, styleValue, withStyles } from './style';
import { buildTable, readColumns } from './tables';

export const isCard = (shape?: Shape): shape is CardShape => CARDS.some((name) => name === shape);

export const writtenGroups = (diagram: Diagram) =>
  new Set(diagram.nodes.filter((n) => n.group).map((n) => n.id));

/** 部品の id から、それをまとめて書いている図形の id を引く。 */
export const partsOf = (cards: Map<string, Card>) =>
  new Map([...cards].flatMap(([id, { parts }]) => parts.map((p) => [p.id, id] as const)));

const textOf = (cell: Cell) => labelToText(cell.label, cell.isHtml);

export interface Card {
  shape: CardShape;
  /** 中の部品すべて。 */
  parts: Cell[];
  /** 表の行。 */
  rows?: Cell[];
  name: Cell;
  fields?: { id: Cell; text: Cell };
  requirement?: DiagramNode['requirement'];
  members?: string[];
}

// @trace SPEC-EXT-011
/** パレットと同じ順の部品だけをまとめる。部品に接続や中身がある場合も隠さない。 */
export function readCards(
  file: DrawioFile,
  expanded: Set<string>,
  /** 1 行にまとめて書く接続がつながっているもの。表の列なら、まとめると接続が書けなくなる。 */
  joined: Set<string> = new Set(),
): Map<string, Card> {
  const cards = new Map<string, Card>();
  const used = new Set<string | null>();
  for (const cell of file.cells.values()) {
    used.add(cell.ref('parent')).add(cell.ref('source')).add(cell.ref('target'));
  }
  const kids = new Map<string | null, Cell[]>();
  for (const cell of file.cells.values()) {
    const parent = cell.ref('parent');
    const list = kids.get(parent);
    if (list) list.push(cell);
    else kids.set(parent, [cell]);
  }
  for (const cell of file.cells.values()) {
    if (cell.isVertex && !expanded.has(cell.id)) {
      const table = readColumns(cell, (c) => kids.get(c.id) ?? []);
      const parts = table ? [...table.rows, ...table.cells] : [];
      if (table && !parts.some((c) => joined.has(c.id))) {
        const { rows, members } = table;
        cards.set(cell.id, { shape: 'table', parts, rows, name: cell, members });
        continue;
      }
    }
    if (
      !cell.isVertex ||
      expanded.has(cell.id) ||
      styleValue(cell.style, 'childLayout') !== 'stackLayout'
    )
      continue;
    const parts = file.children(cell.id);
    if (parts.some((c) => !c.isVertex || used.has(c.id))) continue;
    const members = readMembers(cell, parts);
    if (members) cards.set(cell.id, { shape: 'class', parts, name: cell, members });
    if (members || cell.label) continue;
    const [head, name, divider, body, ident, space] = parts;
    if (!head || !name || !divider || !body || !hasFlag(divider.style, 'line') || divider.label)
      continue;
    const shape = SYSML.find((s) => textOf(head) === `<<${s}>>`);
    if (!shape) continue;
    if (shape !== 'requirement') {
      if (parts.length === 4 && !body.label) cards.set(cell.id, { shape, parts, name });
      continue;
    }
    if (parts.length !== 6 || !ident || !space || space.label) continue;
    const text = /^text="(.*)"$/s.exec(textOf(body))?.[1];
    const id = /^Id="(.*)"$/s.exec(textOf(ident))?.[1];
    if (text === undefined || id === undefined || text.trim() !== text || id.trim() !== id)
      continue;
    cards.set(cell.id, {
      shape,
      parts,
      name,
      fields: { text: body, id: ident },
      requirement: { id, text },
    });
  }
  return cards;
}

const STACK =
  'fontStyle=1;align=center;verticalAlign=middle;childLayout=stackLayout;horizontal=1;horizontalStack=0;resizeParent=1;resizeParentMax=0;resizeLast=0;marginBottom=0;';
const ROW =
  'html=1;align=center;spacing=0;verticalAlign=middle;strokeColor=none;fillColor=none;whiteSpace=wrap;';
const FIELD = `${ROW.replace('align=center;', 'align=left;')}spacingLeft=10;spacingRight=10;`;
const DIVIDER =
  'line;strokeWidth=0.25;fillColor=none;align=left;verticalAlign=middle;spacingTop=-1;spacingLeft=3;spacingRight=3;rotatable=0;labelPosition=right;points=[];portConstraint=eastwest;';

export const fieldLabel = (key: 'id' | 'text', value: string) =>
  `${key === 'id' ? 'Id' : 'text'}="${value}"`;

const MIN_WIDTH = 200;
const MAX_WIDTH = 320;
const LINE = 16;

/** 図形の中に、パレットから置いたときと同じ部品を作る。長い行は折り返し、その分だけ高くする。 */
// @trace SPEC-PAT-026
export function buildCard(
  file: DrawioFile,
  cell: Cell,
  node: DiagramNode,
  reserved: ReadonlyMap<string, DiagramNode>,
): void {
  if (node.shape === 'table') {
    buildTable(file, cell, node, reserved);
    return;
  }
  if (node.shape === 'class') {
    buildClass(file, cell, node, reserved);
    return;
  }
  const rows: [string, string, number][] = [
    [`<<${node.shape}>>`, `${ROW}spacingTop=3;`, 16],
    [node.label, `${ROW}fontStyle=1;`, 18],
    ['', DIVIDER, 8],
  ];
  if (node.requirement) {
    rows.push([fieldLabel('text', node.requirement.text), FIELD, 16]);
    rows.push([fieldLabel('id', node.requirement.id), FIELD, 16]);
  }
  rows.push(['', ROW, node.requirement ? 26 : 58]);
  const longest = Math.max(...rows.flatMap(([label]) => label.split('\n').map(textWidth)));
  const width = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.ceil((longest * 7 + 24) / 10) * 10));
  let y = 0;
  let n = 0;
  for (const [label, style, base] of rows) {
    const height = base + LINE * (wrappedLines(label, width) - 1);
    let id: string;
    do id = `${cell.id}-part-${++n}`;
    while (file.cells.has(id) || reserved.has(id));
    const { value } = replaceLabel('', label, true);
    file.addVertex(id, value, style, cell.id, { x: 0, y, width, height });
    y += height;
  }
  cell.label = '';
  cell.style = withStyles(STACK, colorsOf(cell.style));
  cell.rect = { ...cell.rect, width, height: y };
}

/** 書き換えたラベルが部品に収まらなければ、部品を高くし、下の部品をずらす。 */
export function growPart(file: DrawioFile, card: Card, part: Cell): void {
  const { rect } = part;
  const more = LINE * wrappedLines(textOf(part), rect.width) - rect.height;
  if (more <= 0) return;
  part.rect = { ...rect, height: rect.height + more };
  for (const below of card.parts.slice(card.parts.indexOf(part) + 1)) {
    below.rect = { ...below.rect, y: below.rect.y + more };
  }
  const frame = file.cells.get(part.ref('parent') ?? '') as Cell;
  frame.rect = { ...frame.rect, height: frame.rect.height + more };
}
