import type { Cell, DrawioFile, Point, Rect } from './drawio';
import { header, labelBelow } from './layout';
import { type Around, autoLine, grow, hits, type Line, lineLength, routeLine } from './router';
import { styleValue } from './style';

/** 折れ点で道を決められる線の引き方。指定なしは直線。 */
const BENDABLE = [undefined, 'none', 'orthogonalEdgeStyle', 'segmentEdgeStyle'];

/** Draw.io に任せる線と図形の間に、最低限ほしい間隔。 */
const NEAR = 10;

/** 渡した線が図形に当たるなら、避ける折れ点を付ける。ほかの線と図形は変えない。 */
// @trace SPEC-PAT-013 SPEC-PAT-014 SPEC-PAT-015
export function wire(file: DrawioFile, edges: Iterable<Cell>): void {
  const todo = new Set(edges);
  if (todo.size === 0) return;
  const cells = [...file.cells.values()];
  const isHidden = hiddenIn(file);
  const shapes = cells
    .filter((c) => c.isVertex && !file.isOnEdge(c) && !isHidden(c))
    .map((cell) => ({ cell, rect: file.absolute(cell) }));
  const labels = shapes.flatMap(({ cell, rect }) => labelBelow(cell, rect) ?? []);
  const drawn = drawnLines(file);
  const lines = [...drawn].flatMap(([edge, line]) => (todo.has(edge) ? [] : [line]));
  const blocked: { edge: Cell; source: Rect; target: Rect; auto: Line; obstacles: Rect[] }[] = [];
  for (const edge of todo) {
    const auto = drawn.get(edge);
    if (!auto) continue;
    const { source, target } = endsOf(file, edge) as Ends;
    const obstacles = [...shapes.map((s) => s.rect), ...labels].filter((r) =>
      isBetween(r, source, target),
    );
    const isClear = !obstacles.some((r) => hits(auto, grow(r, NEAR)));
    if (isClear || !BENDABLE.includes(styleValue(edge.style, 'edgeStyle'))) lines.push(auto);
    else blocked.push({ edge, source, target, auto, obstacles });
  }

  // 短い線から決めると、長い線が外側を回り、交差が減る
  blocked.sort((a, b) => lineLength(a.auto) - lineLength(b.auto));
  for (const { edge, source, target, auto, obstacles } of blocked) {
    const soft = shapes
      .filter(({ rect }) => contains(rect, source) || contains(rect, target))
      .flatMap(({ cell, rect }) => frame(rect, header(cell)));
    const around: Around = {
      lines,
      soft,
      exit: fixedEnd(edge.style, 'exit'),
      entry: fixedEnd(edge.style, 'entry'),
    };
    const line = routeLine(source, target, obstacles, around);
    lines.push(line ?? auto);
    if (!line) continue;
    const origin = originOf(file, edge);
    edge.points = bendsOf(line).map((p) => shift(p, origin, -1));
  }
}

interface Ends {
  source: Rect;
  target: Rect;
}

function endsOf(file: DrawioFile, edge: Cell): Ends | undefined {
  const [source, target] = (['source', 'target'] as const).map((name) => {
    const cell = file.cells.get(edge.ref(name) ?? '');
    return cell?.isVertex ? file.absolute(cell) : undefined;
  });
  if (!source || !target || contains(source, target) || contains(target, source)) return undefined;
  return { source, target };
}

/** 見えている線の、ページ上の道筋。折れ点がなければ、Draw.io が引く形で見積もる。 */
// @trace SPEC-PAT-016
export function drawnLines(file: DrawioFile): Map<Cell, Line> {
  const isHidden = hiddenIn(file);
  const result = new Map<Cell, Line>();
  for (const edge of file.cells.values()) {
    const ends = edge.isEdge && !isHidden(edge) ? endsOf(file, edge) : undefined;
    if (!ends) continue;
    const origin = originOf(file, edge);
    const points = edge.points.map((p) => shift(p, origin, 1));
    const [first, last] = [points[0], points.at(-1)];
    result.set(
      edge,
      first && last
        ? [nearest(ends.source, first), ...points, nearest(ends.target, last)]
        : autoLine(ends.source, ends.target),
    );
  }
  return result;
}

const nearest = (r: Rect, p: Point): Point => ({
  x: Math.min(Math.max(p.x, r.x), r.x + r.width),
  y: Math.min(Math.max(p.y, r.y), r.y + r.height),
});

/** 折れ点。まっすぐな線は、Draw.io が別の道を選ばないよう、途中の 2 点で固定する（1 点では固定されない）。 */
function bendsOf(line: Line): Point[] {
  if (line.length > 2) return line.slice(1, -1);
  const [a, b] = line as [Point, Point];
  return [1 / 3, 2 / 3].map((f) => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }));
}

/** 避ける図形か。端を入れているグループや背景と、端の中身は避けない。 */
function isBetween(r: Rect, source: Rect, target: Rect): boolean {
  return [source, target].every((end) => !contains(r, end) && !contains(end, r));
}

/** グループの枠線と見出し。線はまたぐだけにして、沿って走らせない。 */
function frame(r: Rect, heading: number): Rect[] {
  const side = 6;
  const tall = { y: r.y, width: side * 2, height: r.height };
  const wide = { x: r.x, width: r.width, height: side * 2 };
  return [
    { ...tall, x: r.x - side },
    { ...tall, x: r.x + r.width - side },
    { ...wide, y: r.y + r.height - side },
    { ...wide, y: r.y - side, height: side * 2 + heading },
  ];
}

/** 隠したレイヤーや、折りたたんだグループの中にあるか。 */
function hiddenIn(file: DrawioFile): (cell: Cell) => boolean {
  return (cell) => {
    if (!cell.isVisible) return true;
    for (let up = file.cells.get(cell.ref('parent') ?? ''); up; ) {
      if (!up.isVisible || up.isCollapsed) return true;
      up = file.cells.get(up.ref('parent') ?? '');
    }
    return false;
  };
}

/** つなぐ位置が決められていれば、図形の中での割合。 */
function fixedEnd(style: string, name: 'exit' | 'entry'): Point | undefined {
  const [x, y] = [styleValue(style, `${name}X`), styleValue(style, `${name}Y`)];
  return x === undefined || y === undefined ? undefined : { x: Number(x), y: Number(y) };
}

function originOf(file: DrawioFile, edge: Cell): Point {
  const parent = file.cells.get(edge.ref('parent') ?? '');
  return parent?.isVertex ? file.absolute(parent) : { x: 0, y: 0 };
}

const shift = (p: Point, by: Point, sign: 1 | -1): Point => ({
  x: p.x + by.x * sign,
  y: p.y + by.y * sign,
});

const contains = (outer: Rect, inner: Rect): boolean =>
  outer.x <= inner.x &&
  outer.y <= inner.y &&
  outer.x + outer.width >= inner.x + inner.width &&
  outer.y + outer.height >= inner.y + inner.height;
