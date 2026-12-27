import { isBadge } from './badge';
import type { Cell, DrawioFile, Rect } from './drawio';
import { header, PADDING, union } from './layout';
import { hasFlag, styleValue, withStyles } from './style';

/** 畳んだ枠の、見出しがないときの高さ。 */
const MIN_HEIGHT = 30;

/** 矢印の先を隠して畳む図形か。そうでなければ、枠を縮めて中身を隠す。 */
const isTree = (cell: Cell) => styleValue(cell.style, 'treeFolding') === '1';

const isFrame = (cell: Cell) =>
  hasFlag(cell.style, 'swimlane') || styleValue(cell.style, 'container') === '1';

/** 中に図形を入れるもので、枠を縮めて畳むか。 */
export const isBox = (file: DrawioFile, cell: Cell) =>
  !isTree(cell) &&
  (isFrame(cell) || file.children(cell.id).some((c) => c.isVertex && !isBadge(file, c)));

/**
 * 畳んだ図形から矢印をたどって、隠れる図形と線。Draw.io が ⊟ を押したときに隠すものと同じ。
 * ほかの畳んだ図形に着いたら、その先はたどらない。
 */
export function hiddenByTree(file: DrawioFile, isRoot = (_: Cell) => true): Set<Cell> {
  const outgoing = new Map<string, Cell[]>();
  for (const cell of file.cells.values()) {
    const source = cell.isEdge ? cell.ref('source') : null;
    if (source !== null) outgoing.set(source, [...(outgoing.get(source) ?? []), cell]);
  }
  const hidden = new Set<Cell>();
  for (const root of file.cells.values()) {
    if (!root.isVertex || !root.isCollapsed || !isTree(root) || !isRoot(root)) continue;
    const seen = new Set<Cell>();
    const waiting = [root];
    for (let from = waiting.pop(); from; from = waiting.pop()) {
      for (const edge of outgoing.get(from.id) ?? []) {
        const target = file.cells.get(edge.ref('target') ?? '');
        if (!target?.isVertex || seen.has(edge)) continue;
        seen.add(edge);
        hidden.add(edge);
        if (target === root) continue;
        hidden.add(target);
        if (!target.isCollapsed) waiting.push(target);
      }
    }
  }
  return hidden;
}

/** 印だけを付け外しする。矢印の先の表示は、後で showTree がまとめて合わせる。 */
// @trace SPEC-PAT-048
export function setFolded(file: DrawioFile, cell: Cell, isFolded: boolean): void {
  if (cell.isCollapsed === isFolded) return;
  if (isBox(file, cell)) {
    // 印のない枠は、Draw.io で開けない
    const canFold = isFrame(cell)
      ? styleValue(cell.style, 'collapsible') !== '0'
      : styleValue(cell.style, 'collapsible') === '1';
    if (isFolded && !canFold) cell.style = withStyles(cell.style, { collapsible: '1' });
    const now = cell.rect;
    const other = cell.alternateBounds;
    const size = isFolded ? foldedSize(cell) : openSize(file, cell);
    cell.rect = {
      ...now,
      width: other?.width || size.width,
      height: other?.height || size.height,
    };
    cell.alternateBounds = now;
  } else if (isFolded && !isTree(cell)) {
    cell.style = withStyles(cell.style, { treeFolding: '1' });
  }
  cell.isCollapsed = isFolded;
}

const foldedSize = (cell: Cell) => ({
  width: cell.rect.width,
  height: Math.max(header(cell), MIN_HEIGHT),
});

function openSize(file: DrawioFile, cell: Cell): { width: number; height: number } {
  const kids = file.children(cell.id).filter((c) => c.isVertex && !c.isRelative);
  if (kids.length === 0) return cell.rect;
  const inside: Rect = union(kids.map((c) => c.rect));
  return {
    width: Math.max(cell.rect.width, inside.x + inside.width + PADDING),
    height: Math.max(cell.rect.height, inside.y + inside.height + PADDING),
  };
}

/**
 * 矢印の先の表示を、畳んだ印に合わせる。before は、書き換える前に隠れていたもの。
 * 畳んだ図形の先にもともと見えていたものは、今畳んだのでなければ隠さない。
 */
// @trace SPEC-PAT-048
export function showTree(
  file: DrawioFile,
  before: Set<Cell>,
  folded: ReadonlySet<string>,
  isNew: (cell: Cell) => boolean,
): void {
  const after = hiddenByTree(file);
  for (const cell of before) {
    if (!after.has(cell) && file.cells.get(cell.id) === cell) cell.isVisible = true;
  }
  for (const cell of hiddenByTree(file, (root) => folded.has(root.id))) cell.isVisible = false;
  const fresh = [...after].filter(isNew);
  for (const cell of fresh) if (cell.isVertex) cell.isVisible = false;
  const isHidden = (id: string | null) => file.cells.get(id ?? '')?.isVisible === false;
  for (const cell of fresh) {
    if (cell.isEdge && (isHidden(cell.ref('source')) || isHidden(cell.ref('target')))) {
      cell.isVisible = false;
    }
  }
}
