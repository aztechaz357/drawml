import type { Point, Rect } from './drawio';
import { pinnedLine } from './pinned';
import { autoLine, type Line } from './router';
import { styleValue } from './style';

/** 線の両端の図形と、折れ点。位置はすべてページの左上が基準。 */
export interface Wire {
  source: Rect;
  target: Rect;
  points: Point[];
  style: string;
}

/** 折れ点で道を決められる線の引き方。指定なしは直線。 */
const STRAIGHT = [undefined, 'none'];
const ORTHOGONAL = ['orthogonalEdgeStyle', 'segmentEdgeStyle'];

/** 折れ点で道を決められる線か。 */
export function isBendable(style: string): boolean {
  const kind = styleValue(style, 'edgeStyle');
  return [...STRAIGHT, ...ORTHOGONAL].includes(kind);
}

export const center = (r: Rect): Point => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

/** つなぐ位置が決められていれば、図形の中での割合。 */
export function fixedEnd(style: string, name: 'exit' | 'entry'): Point | undefined {
  const [x, y] = [styleValue(style, `${name}X`), styleValue(style, `${name}Y`)];
  return x === undefined || y === undefined ? undefined : { x: Number(x), y: Number(y) };
}

/** 図形の中心から toward に向かう線が、図形の縁を出るところ。toward が中にあれば、中心。 */
export function border(r: Rect, toward: Point): Point {
  const c = center(r);
  const [dx, dy] = [toward.x - c.x, toward.y - c.y];
  const scale = Math.min(
    dx === 0 ? Number.POSITIVE_INFINITY : r.width / 2 / Math.abs(dx),
    dy === 0 ? Number.POSITIVE_INFINITY : r.height / 2 / Math.abs(dy),
  );
  return scale < 1 ? { x: c.x + dx * scale, y: c.y + dy * scale } : c;
}

/** Draw.io が今の図で引く道筋。 */
// @trace SPEC-PAT-034
export function pathOf({ source, target, points, style }: Wire): Line {
  const [exit, entry] = [fixedEnd(style, 'exit'), fixedEnd(style, 'entry')];
  const at = (r: Rect, f: Point) => ({ x: r.x + r.width * f.x, y: r.y + r.height * f.y });
  const from = exit && at(source, exit);
  const to = entry && at(target, entry);
  if (STRAIGHT.includes(styleValue(style, 'edgeStyle'))) {
    const start = from ?? border(source, points[0] ?? to ?? center(target));
    return [start, ...points, to ?? border(target, points.at(-1) ?? from ?? center(source))];
  }
  if (points.length > 0) return throughPoints(source, target, points, from, to);
  if (!from && !to) return autoLine(source, target);
  return pinnedLine(source, target, exit, entry);
}

/**
 * 折れ点のある直角の線。縦と横を交互に進み、折れ点ごとに向きを変える。
 *
 * 折れ点の 1 つ 1 つは、縦か横の 1 本の直線が通る位置を決める。
 * 最初の直線の向きは、始点からまっすぐ届くほう。決まらなければ、終点の側から数えて決める。
 */
function throughPoints(
  source: Rect,
  target: Rect,
  points: Point[],
  from: Point | undefined,
  to: Point | undefined,
): Line {
  const start: End = { rect: source, pin: from };
  const goal: End = { rect: target, pin: to };
  const [first, last] = [points[0] as Point, points.at(-1) as Point];
  const isOdd = points.length % 2 === 1;
  const startsLevel = directionTo(start, first) ?? flipIf(directionTo(goal, last), isOdd) ?? true;

  // 端 → 折れ点 → 端の順に、縦と横の直線を並べる。隣り合う直線の交わるところが、線の角になる
  const isLevelAt = (i: number) => (i % 2 === 0) === startsLevel;
  const at = (p: Point, isLevel: boolean) => (isLevel ? p.y : p.x);
  const tracks = [first, ...points].map((p, i) => at(p, isLevelAt(i)));
  const corners = tracks.slice(1).map((v, i): Point => {
    const before = tracks[i] as number;
    return isLevelAt(i) ? { x: v, y: before } : { x: before, y: v };
  });
  const endsLevel = isLevelAt(points.length);
  const line = [
    ...turnAt(start, tracks[0] as number, startsLevel),
    ...corners,
    ...turnAt(goal, tracks.at(-1) as number, endsLevel),
  ];
  while (!from && line[0] && isIn(line[0], source)) line.shift();
  while (!to && line.length > 0 && isIn(line.at(-1) as Point, target)) line.pop();
  const head = from ?? nearest(source, line[0] ?? to ?? center(target));
  return [head, ...line, to ?? nearest(target, line.at(-1) ?? head)];
}

/** 線の端。pin は、つなぐ位置が決まっているときの点。 */
interface End {
  rect: Rect;
  pin: Point | undefined;
}

/** その端から折れ点へ、横（true）と縦（false）のどちらでまっすぐ届くか。両方かどちらでもなければ undefined。 */
function directionTo({ rect, pin }: End, p: Point): boolean | undefined {
  const level = pin ? Math.abs(pin.y - p.y) < 1 : isInY(p, rect);
  const upright = pin ? Math.abs(pin.x - p.x) < 1 : isInX(p, rect);
  return level === upright ? undefined : level;
}

const flipIf = (value: boolean | undefined, isFlipped: boolean) =>
  value === undefined ? undefined : value !== isFlipped;

/** 端から直線にまっすぐ乗れなければ、そこで曲がる角。 */
function turnAt({ rect, pin }: End, track: number, isLevel: boolean): Point[] {
  const p = pin ?? center(rect);
  const corner = isLevel ? { x: p.x, y: track } : { x: track, y: p.y };
  if (pin) return Math.abs(corner.x - p.x) < 1 && Math.abs(corner.y - p.y) < 1 ? [] : [corner];
  return isIn(corner, rect) ? [] : [corner];
}

const isInX = (p: Point, r: Rect) => p.x >= r.x && p.x <= r.x + r.width;
const isInY = (p: Point, r: Rect) => p.y >= r.y && p.y <= r.y + r.height;
const isIn = (p: Point, r: Rect) => isInX(p, r) && isInY(p, r);

const nearest = (r: Rect, p: Point): Point => ({
  x: Math.min(Math.max(p.x, r.x), r.x + r.width),
  y: Math.min(Math.max(p.y, r.y), r.y + r.height),
});
