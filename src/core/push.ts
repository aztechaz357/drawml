import type { Cell, DrawioFile, Rect } from './drawio';
import { readDiagram } from './extract';
import { findJoints } from './joint';
import { footprint, MARGIN, PADDING } from './layout';
import { styleValue } from './style';
import { isLocked } from './wiring';

/** 図の、書き換える前の姿。今の姿と比べて、伸びたところを知る。 */
interface Change {
  old: DrawioFile;
  now: DrawioFile;
  /** 新しいか移したばかりで、置き場所をこれから決める図形。 */
  pending: ReadonlySet<string>;
}

/**
 * クラスや表が下に伸びて重なるようになった図形を、重ならないところまで下にずらす。
 * グループからはみ出したら、グループを広げ、その外側でも同じようにする。
 * ずらした図形の数を返す。グループは、中身ごと 1 つと数える。
 */
// @trace SPEC-PAT-039
export function pushDown(change: Change): number {
  const { old, now, pending } = change;
  const cards = [...readDiagram(now).cards.keys()];
  const grown = new Map<string, Set<Cell>>();
  const add = (cell: Cell) => {
    const box = boxOf(now, cell);
    grown.set(box, (grown.get(box) ?? new Set()).add(cell));
  };
  for (const id of cards) {
    const [cell, was] = [now.cells.get(id) as Cell, old.cells.get(id)];
    if (!was || pending.has(id) || boxOf(now, cell) !== boxOf(old, was)) continue;
    if (bottom(cell.rect) > bottom(was.rect)) add(cell);
  }

  const moved = new Map<Cell, number>();
  // 内側の入れ物から順に見る。広げたグループは、その外側で伸びた図形として扱う
  while (grown.size > 0) {
    const box = [...grown.keys()].reduce((a, b) => (depth(now, b) > depth(now, a) ? b : a));
    const seeds = [...(grown.get(box) as Set<Cell>)];
    grown.delete(box);
    const group = now.cells.get(box);
    if (group && styleValue(group.style, 'childLayout') !== undefined) continue;
    const touched = new Set([...seeds, ...pushIn(change, box, seeds, moved)]);
    if (group?.isVertex && !group.isCollapsed && enlarge(change, group, touched)) add(group);
  }
  followEdges(change, moved);
  return moved.size;
}

/** 1 つの入れ物の中で、伸びた図形の下にあるものを順にずらす。 */
function pushIn(
  { old, now, pending }: Change,
  box: string,
  seeds: Cell[],
  moved: Map<Cell, number>,
): Cell[] {
  const kids = [...now.cells.values()].flatMap((cell) => {
    const was = old.cells.get(cell.id);
    const isSettled =
      cell.isVertex && was?.isVertex && !pending.has(cell.id) && boxOf(now, cell) === box;
    if (!isSettled || boxOf(old, was) !== box) return [];
    if (cell.isRelative || !cell.isVisible || isLocked(now, cell)) return [];
    return [{ cell, before: footprint(was) }];
  });
  // 上にあるもの、重なっていれば大きいもの（背景）から決める
  kids.sort((a, b) => a.before.y - b.before.y || b.before.height - a.before.height);
  const beforeOf = new Map(kids.map((k) => [k.cell, k.before]));
  const pushed: Cell[] = [];
  const shift = (cell: Cell, by: number) => {
    cell.rect = { ...cell.rect, y: cell.rect.y + by };
    moved.set(cell, (moved.get(cell) ?? 0) + by);
    if (!pushed.includes(cell)) pushed.push(cell);
  };
  const queue = seeds.filter((c) => beforeOf.has(c));
  for (let from = queue.shift(); from; from = queue.shift()) {
    const was = beforeOf.get(from) as Rect;
    for (const { cell, before } of kids) {
      const gap = before.y - bottom(was);
      if (cell === from || gap < 0) continue;
      const [r, s] = [footprint(from), footprint(cell)];
      if (!overlaps(r, s)) continue;
      const by = Math.ceil(bottom(r) + Math.min(gap, MARGIN) - s.y);
      shift(cell, by);
      queue.push(cell);
      // 上に載せてある図形も、一緒に動かす
      for (const on of kids) {
        if (on.cell === cell || !contains(before, on.before)) continue;
        shift(on.cell, by);
        queue.push(on.cell);
      }
    }
  }
  return pushed;
}

/** 動かした中身が収まるように、グループを下に広げる。もともとはみ出していた分は、そのままにする。 */
function enlarge({ old, now }: Change, group: Cell, touched: Set<Cell>): boolean {
  const was = old.cells.get(group.id);
  if (!was) return false;
  const need = Math.max(
    ...[...touched].map((cell) => {
      const before = footprint(old.cells.get(cell.id) as Cell);
      const room = was.rect.height - bottom(before);
      return room < 0
        ? 0
        : bottom(footprint(now.cells.get(cell.id) as Cell)) + Math.min(room, PADDING);
    }),
  );
  if (need <= group.rect.height) return false;
  group.rect = { ...group.rect, height: Math.ceil(need) };
  return true;
}

/** 両端が同じだけ動いた線の折れ点と、接続の丸を、一緒に動かす。 */
function followEdges({ old, now }: Change, moved: Map<Cell, number>): void {
  if (moved.size === 0) return;
  /** ページの中で下がった量。中身は、入れ物と一緒に下がる。 */
  const fall = (id: string | null): number => {
    let sum = 0;
    for (let c = now.cells.get(id ?? ''); c; c = now.cells.get(c.ref('parent') ?? '')) {
      sum += moved.get(c) ?? 0;
    }
    return sum;
  };
  for (const { ball, source, target } of findJoints(now)) {
    const by = fall(source) - fall(ball.id);
    if (!old.cells.has(ball.id) || by <= 0 || fall(source) !== fall(target)) continue;
    ball.rect = { ...ball.rect, y: ball.rect.y + by };
    moved.set(ball, by);
  }
  for (const edge of now.cells.values()) {
    if (!edge.isEdge || !old.cells.has(edge.id)) continue;
    const [a, b] = [fall(edge.ref('source')), fall(edge.ref('target'))];
    const by = a - fall(edge.ref('parent'));
    if (a === b && by !== 0) edge.shiftPoints(0, by);
  }
}

/** 図形が入っているグループ。レイヤーは重なって見えるので、まとめて 1 つとみなす。 */
function boxOf(file: DrawioFile, cell: Cell): string {
  const parent = file.cells.get(cell.ref('parent') ?? '');
  return parent?.isVertex || parent?.isEdge ? parent.id : '';
}

function depth(file: DrawioFile, id: string): number {
  let n = 0;
  for (let c = file.cells.get(id); c; c = file.cells.get(c.ref('parent') ?? '')) n++;
  return n;
}

const bottom = (r: Rect) => r.y + r.height;

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < bottom(b) && b.y < bottom(a);

const contains = (outer: Rect, inner: Rect) =>
  outer.x <= inner.x &&
  outer.y <= inner.y &&
  outer.x + outer.width >= inner.x + inner.width &&
  bottom(outer) >= bottom(inner);
