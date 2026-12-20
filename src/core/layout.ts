import type { Cell, DrawioFile, Rect } from './drawio';
import { textWidth } from './formatter';
import type { DiagramEdge, DiagramNode } from './model';
import { hasFlag, styleValue } from './style';

const GAP_X = 100;
const GAP_Y = 40;
const PADDING = 30;
const MARGIN = 20;
const PAGE_ORIGIN = 40;

export interface Placement {
  /** 置き場所をこれから決める図形。 */
  pending: Set<string>;
  /** 新しく作ったグループ。中身に合わせて大きさを決める。 */
  freshGroups: Set<string>;
  /** 新しいグループに入れた、今ある図形のページ上の位置。動かさずに枠で囲む。 */
  anchors: Map<string, Rect>;
}

/** ラベルが入る大きさ。 */
export function defaultSize(node: DiagramNode): { width: number; height: number } {
  if (node.shape === 'actor') return { width: 30, height: 60 };
  const lines = node.label.split('\n');
  const longest = Math.max(...lines.map(textWidth));
  const width = Math.min(260, Math.max(120, Math.ceil((longest * 7 + 24) / 10) * 10));
  const wrapped = lines.reduce(
    (n, l) => n + Math.max(1, Math.ceil((textWidth(l) * 7) / (width - 20))),
    0,
  );
  const min = { text: 30, cylinder: 80, diamond: 80, cloud: 80 } as Partial<Record<string, number>>;
  const height = Math.max(min[node.shape ?? ''] ?? 60, wrapped * 16 + 28);
  return { width, height };
}

/** 新しい図形の位置を、内側のグループから順に決める。今ある図形は動かさない。 */
export function place(file: DrawioFile, edges: DiagramEdge[], todo: Placement): void {
  const { pending, freshGroups, anchors } = todo;
  const parents = new Set<string>();
  for (const id of [...pending, ...anchors.keys()]) {
    const parent = file.cells.get(id)?.ref('parent');
    if (parent) parents.add(parent);
  }
  for (const id of freshGroups) parents.add(id);
  // 囲んだ枠や広げたグループは、その外側にも影響するので、外側も順に見る
  for (const id of [...parents]) {
    let up = file.cells.get(id)?.ref('parent');
    while (up && file.cells.get(up)?.isVertex) {
      parents.add(up);
      up = file.cells.get(up)?.ref('parent');
    }
  }
  const byDepth = [...parents].sort((a, b) => depth(file, b) - depth(file, a));

  for (const id of byDepth) {
    const container = file.cells.get(id) as Cell;
    const kids = file.children(id).filter((c) => c.isVertex);
    const fresh = freshGroups.has(id);
    const anchored = kids.filter((c) => anchors.has(c.id));
    if (fresh && anchored.length > 0) {
      const bounds = union(anchored.map((c) => anchors.get(c.id) as Rect));
      const top = PADDING + header(container);
      const frame = {
        x: bounds.x - PADDING,
        y: bounds.y - top,
        width: bounds.width + PADDING * 2,
        height: bounds.height + top + PADDING,
      };
      for (const c of anchored) moveTo(c, anchors.get(c.id) as Rect, frame);
      anchors.set(id, frame);
      pending.delete(id);
      container.rect = frame;
    } else if (!fresh) {
      const origin = container.isVertex ? file.absolute(container) : { x: 0, y: 0 };
      for (const c of anchored) moveTo(c, anchors.get(c.id) as Rect, origin);
    }

    const waiting = kids.filter((c) => pending.has(c.id));
    const settled = kids.filter((c) => !pending.has(c.id));
    const links = liftEdges(file, edges, id);
    if (settled.length === 0) {
      const left = container.isVertex ? PADDING : PAGE_ORIGIN;
      arrange(waiting, links, left, left + header(container));
    } else {
      fill(container, waiting, settled, links);
    }
    if (container.isVertex && kids.length > 0)
      resize(container, kids, fresh && anchored.length === 0);
  }
}

/** 矢印を、同じ親の子どうしのつながりに直す。 */
function liftEdges(file: DrawioFile, edges: DiagramEdge[], parent: string): [string, string][] {
  const lift = (id: string): string | null => {
    for (let c = file.cells.get(id); c; c = file.cells.get(c.ref('parent') ?? '')) {
      if (c.ref('parent') === parent) return c.id;
    }
    return null;
  };
  const links: [string, string][] = [];
  for (const e of edges) {
    const [s, t] = [lift(e.source), lift(e.target)];
    if (s !== null && t !== null && s !== t) links.push([s, t]);
  }
  return links;
}

/** 矢印の流れに沿って、左から右へ列に並べる。矢印がなければ格子に並べる。 */
function arrange(cells: Cell[], links: [string, string][], left: number, top: number): void {
  const columns: Cell[][] = [];
  if (links.length === 0) {
    const perRow = Math.ceil(Math.sqrt(cells.length));
    cells.forEach((c, i) => {
      const column = i % perRow;
      columns[column] = [...(columns[column] ?? []), c];
    });
  } else {
    const rank = ranks(
      cells.map((c) => c.id),
      links,
    );
    for (const c of cells) {
      const r = rank.get(c.id) ?? 0;
      columns[r] = [...(columns[r] ?? []), c];
    }
    // 交差を減らすため、前の列のつながる相手の順に並べる
    const row = new Map<string, number>();
    for (const column of columns) {
      const key = (c: Cell) => {
        const from = links.flatMap(([s, t]) =>
          t === c.id && row.has(s) ? [row.get(s) as number] : [],
        );
        return from.length > 0 ? from.reduce((a, b) => a + b, 0) / from.length : Number.MAX_VALUE;
      };
      const keys = new Map(column.map((c) => [c, key(c)]));
      column.sort((a, b) => (keys.get(a) as number) - (keys.get(b) as number));
      column.forEach((c, i) => {
        row.set(c.id, i);
      });
    }
  }
  const heightOf = (column: Cell[]) =>
    column.reduce((h, c) => h + c.rect.height, 0) + GAP_Y * (column.length - 1);
  const tallest = Math.max(0, ...columns.map(heightOf));
  let x = left;
  for (const column of columns) {
    const width = Math.max(...column.map((c) => c.rect.width));
    let y = top + (tallest - heightOf(column)) / 2;
    for (const c of column) {
      c.rect = { ...c.rect, x: x + (width - c.rect.width) / 2, y };
      y += c.rect.height + GAP_Y;
    }
    x += width + GAP_X;
  }
}

/** 始点からの最長の段数。ループを作る矢印は無視する。 */
function ranks(ids: string[], links: [string, string][]): Map<string, number> {
  const next = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const [s, t] of links) next.get(s)?.push(t);
  const state = new Map<string, 'open' | 'done'>();
  const order: string[] = [];
  const forward: [string, string][] = [];
  const visit = (id: string) => {
    state.set(id, 'open');
    for (const t of next.get(id) ?? []) {
      if (state.get(t) === 'open') continue;
      forward.push([id, t]);
      if (!state.has(t)) visit(t);
    }
    state.set(id, 'done');
    order.unshift(id);
  };
  for (const id of ids) if (!state.has(id)) visit(id);
  const rank = new Map<string, number>(ids.map((id) => [id, 0]));
  for (const id of order) {
    for (const [s, t] of forward) {
      if (s === id) rank.set(t, Math.max(rank.get(t) ?? 0, (rank.get(id) ?? 0) + 1));
    }
  }
  return rank;
}

/** 今ある図形の間に、つながる相手の近くから空きを探して置く。 */
function fill(container: Cell, waiting: Cell[], settled: Cell[], links: [string, string][]): void {
  const placed = new Map(settled.map((c) => [c.id, c.rect]));
  const queue = [...waiting];
  const minX = container.isVertex ? PADDING : 0;
  const minY = container.isVertex ? MARGIN + header(container) : 0;
  const isFree = (r: Rect) =>
    [...placed.values()].every(
      (o) =>
        r.x >= o.x + o.width + MARGIN ||
        o.x >= r.x + r.width + MARGIN ||
        r.y >= o.y + o.height + MARGIN ||
        o.y >= r.y + r.height + MARGIN,
    );
  const down = (r: Rect): Rect => {
    let y = r.y;
    while (!isFree({ ...r, y })) y += 10;
    return { ...r, y };
  };

  while (queue.length > 0) {
    const touching = queue.findIndex((c) =>
      links.some(([s, t]) => (s === c.id && placed.has(t)) || (t === c.id && placed.has(s))),
    );
    const cell = queue.splice(Math.max(0, touching), 1)[0] as Cell;
    const size = cell.rect;
    const from = links.find(([s, t]) => t === cell.id && placed.has(s))?.[0];
    const to = links.find(([s, t]) => s === cell.id && placed.has(t))?.[1];
    const all = union([...placed.values()]);
    let spot: Rect | undefined;
    if (from !== undefined) {
      const near = placed.get(from) as Rect;
      spot = down({ ...size, x: near.x + near.width + GAP_X, y: Math.max(minY, near.y) });
    } else if (to !== undefined) {
      const near = placed.get(to) as Rect;
      const left = near.x - GAP_X - size.width;
      spot =
        left >= minX
          ? down({ ...size, x: left, y: Math.max(minY, near.y) })
          : down({ ...size, x: Math.max(minX, near.x), y: near.y + near.height + GAP_Y });
    } else if (container.isVertex) {
      spot = gapInside(container.rect, size, minX, minY, isFree);
    }
    spot ??= down({ ...size, x: Math.max(minX, all.x), y: all.y + all.height + GAP_Y });
    cell.rect = spot;
    placed.set(cell.id, spot);
  }
}

function gapInside(
  frame: Rect,
  size: Rect,
  minX: number,
  minY: number,
  isFree: (r: Rect) => boolean,
): Rect | undefined {
  for (let y = minY; y + size.height + MARGIN <= frame.height; y += 10) {
    for (let x = minX; x + size.width + MARGIN <= frame.width; x += 10) {
      const spot = { ...size, x, y };
      if (isFree(spot)) return spot;
    }
  }
  return undefined;
}

/** グループを中身が収まる大きさにする。今あるグループは、広げるだけで縮めない。 */
function resize(container: Cell, kids: Cell[], shrink: boolean): void {
  const bounds = union(kids.map((c) => c.rect));
  const width = bounds.x + bounds.width + PADDING;
  const height = bounds.y + bounds.height + PADDING;
  const now = container.rect;
  const overflows = bounds.x + bounds.width > now.width || bounds.y + bounds.height > now.height;
  if (shrink) {
    container.rect = { ...now, width: Math.max(160, width), height };
  } else if (overflows) {
    container.rect = {
      ...now,
      width: bounds.x + bounds.width > now.width ? width : now.width,
      height: bounds.y + bounds.height > now.height ? height : now.height,
    };
  }
}

/** グループの見出しの高さ。 */
export function header(cell: Cell): number {
  if (!cell.isVertex) return 0;
  if (hasFlag(cell.style, 'swimlane')) return Number(styleValue(cell.style, 'startSize') ?? 23);
  return cell.label === '' ? 0 : 20;
}

function moveTo(cell: Cell, absolute: Rect, origin: { x: number; y: number }): void {
  cell.rect = { ...absolute, x: absolute.x - origin.x, y: absolute.y - origin.y };
}

function union(rects: Rect[]): Rect {
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  const right = Math.max(...rects.map((r) => r.x + r.width));
  const bottom = Math.max(...rects.map((r) => r.y + r.height));
  return { x, y, width: right - x, height: bottom - y };
}

function depth(file: DrawioFile, id: string): number {
  let n = 0;
  for (let c = file.cells.get(id); c; c = file.cells.get(c.ref('parent') ?? '')) n++;
  return n;
}
