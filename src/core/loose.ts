import type { Cell, DrawioFile, Point, Rect } from './drawio';
import { LOOSE } from './model';
import { border, center } from './path';
import { grow, hits, type Line } from './router';
import { withoutStyles } from './style';
import { drawnLines, originOf } from './wiring';

export type EdgeEnd = 'source' | 'target';

/** 新しい、つながっていない線の長さ。 */
const LENGTH = 80;
/** ほかの図形や線との間隔。 */
const SPACE = 10;
/** どこにもつながっていない線を、図の下に並べる間隔。 */
const ROW = 40;
const PAGE_ORIGIN = 40;

/** 線の端がつながっている図形の id。どこにもつながっていなければ LOOSE。 */
// @trace SPEC-EXT-020
export function endIdOf(file: DrawioFile, edge: Cell, end: EdgeEnd): string {
  const id = edge.ref(end);
  // Draw.io は、ない図形を指す端を、つながっていないものとして開く
  return id !== null && file.cells.has(id) ? id : LOOSE;
}

/** 線の端を図形から外し、今見えているところに残す。 */
// @trace SPEC-PAT-045
export function detachEnd(file: DrawioFile, edge: Cell, end: EdgeEnd): void {
  const isSource = end === 'source';
  const drawn = drawnLines(file).get(edge);
  const at = (isSource ? drawn?.[0] : drawn?.at(-1)) ?? edgeOfShape(file, edge, end);
  edge.clearRef(end);
  const pin = isSource ? 'exit' : 'entry';
  const pins = ['X', 'Y', 'Dx', 'Dy', 'Perimeter'].map((name) => pin + name);
  edge.style = withoutStyles(edge.style, pins);
  if (at) putEnd(file, edge, end, at);
}

/** もう片方の端もつながっていないなど、線の道筋を見積もれないときの、図形の縁の点。 */
function edgeOfShape(file: DrawioFile, edge: Cell, end: EdgeEnd): Point | undefined {
  const cell = file.cells.get(edge.ref(end) ?? '');
  if (!cell?.isVertex) return undefined;
  const rect = file.absolute(cell);
  const origin = originOf(file, edge);
  const other = edge.terminal(end === 'source' ? 'target' : 'source');
  const bends = edge.points;
  const next = (end === 'source' ? bends[0] : bends.at(-1)) ?? other;
  if (!next) return { x: rect.x + rect.width, y: center(rect).y };
  return border(rect, { x: next.x + origin.x, y: next.y + origin.y });
}

function putEnd(file: DrawioFile, edge: Cell, end: EdgeEnd, at: Point): void {
  const origin = originOf(file, edge);
  edge.setTerminal(end, { x: at.x - origin.x, y: at.y - origin.y });
}

/** 新しい線の、つながっていない端を、ほかの図形や線に重ならないところに置く。 */
// @trace SPEC-PAT-045
export function placeLoose(file: DrawioFile, edges: Cell[]): void {
  if (edges.length === 0) return;
  const shapes = [...file.cells.values()]
    .filter((c) => c.isVertex && !file.isOnEdge(c))
    .map((c) => file.absolute(c));
  const fresh = new Set(edges);
  const taken: Line[] = [...drawnLines(file).values()];
  for (const edge of file.cells.values()) {
    const line = edge.isEdge && !fresh.has(edge) ? looseLine(file, edge) : undefined;
    if (line) taken.push(line);
  }
  for (const edge of edges) {
    const [source, target] = (['source', 'target'] as const).map((end) => {
      const cell = file.cells.get(edge.ref(end) ?? '');
      return cell && file.absolute(cell);
    });
    const line = source
      ? stub(source, shapes, taken)
      : target
        ? [...stub(target, shapes, taken, true)].reverse()
        : below(shapes, taken);
    taken.push(line);
    if (!source) putEnd(file, edge, 'source', line[0] as Point);
    if (!target) putEnd(file, edge, 'target', line.at(-1) as Point);
  }
}

/** 端がつながっていない線の、おおよその道筋。 */
function looseLine(file: DrawioFile, edge: Cell): Line | undefined {
  if (edge.ref('source') !== null && edge.ref('target') !== null) return undefined;
  const origin = originOf(file, edge);
  const inPage = (p: Point) => ({ x: p.x + origin.x, y: p.y + origin.y });
  const pointAt = (end: EdgeEnd) => {
    const cell = file.cells.get(edge.ref(end) ?? '');
    if (cell?.isVertex) return center(file.absolute(cell));
    const at = edge.terminal(end);
    return at && inPage(at);
  };
  const [from, to] = [pointAt('source'), pointAt('target')];
  return from && to ? [from, ...edge.points.map(inPage), to] : undefined;
}

/** 図形からまっすぐ外に出る線。空いている向きがなければ、最初の向きにする。 */
function stub(r: Rect, shapes: Rect[], taken: Line[], isIncoming = false): [Point, Point] {
  const sides: [number, number][] = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];
  if (isIncoming) sides.reverse();
  // 入っているグループの中では、枠をまたいでよい
  const others = shapes.filter((o) => !contains(o, r) && !contains(r, o));
  const candidates = [0.5, 0.25, 0.75].flatMap((at) =>
    sides.map(([dx, dy]): [Point, Point] => {
      const from = {
        x: r.x + r.width * (dx === 0 ? at : (dx + 1) / 2),
        y: r.y + r.height * (dy === 0 ? at : (dy + 1) / 2),
      };
      return [from, { x: from.x + dx * LENGTH, y: from.y + dy * LENGTH }];
    }),
  );
  const isClear = (line: [Point, Point]) => {
    const [from, to] = line;
    const around = grow(boundsOf(line), SPACE / 2);
    return (
      Math.min(to.x, to.y) >= 0 &&
      !others.some((o) => hits([from, to], grow(o, SPACE))) &&
      !taken.some((l) => hits(l, around))
    );
  };
  return candidates.find(isClear) ?? (candidates[0] as [Point, Point]);
}

/** 図のいちばん下に置く、横向きの線。 */
function below(shapes: Rect[], taken: Line[]): [Point, Point] {
  const all = [...shapes, ...taken.map(boundsOf)];
  const x = all.length > 0 ? Math.min(...all.map((r) => r.x)) : PAGE_ORIGIN;
  const y = all.length > 0 ? Math.max(...all.map((r) => r.y + r.height)) + ROW : PAGE_ORIGIN;
  return [
    { x, y },
    { x: x + LENGTH, y },
  ];
}

function boundsOf(line: Line): Rect {
  const [xs, ys] = [line.map((p) => p.x), line.map((p) => p.y)];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

const contains = (outer: Rect, inner: Rect) =>
  outer.x <= inner.x &&
  outer.y <= inner.y &&
  outer.x + outer.width >= inner.x + inner.width &&
  outer.y + outer.height >= inner.y + inner.height;
