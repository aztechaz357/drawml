import type { Point, Rect } from './drawio';
import { type Line, tidy } from './router';

/** 図形から出る線が、曲がる前にまっすぐ進む長さ。 */
const STUB = 10;

type Side = 'up' | 'down' | 'left' | 'right';

const right = (r: Rect) => r.x + r.width;
const bottom = (r: Rect) => r.y + r.height;

/**
 * つなぐ位置が決まっていて、折れ点のない線を Draw.io が引くときの形。
 * exit と entry は、図形の中での割合。本物の Draw.io が引いた線を測り、その規則を書いたもの。
 *
 * 規則は向きによらないので、相手が右下にあり、左右に離れている置き方に直してから引き、元に戻す。
 */
// @trace SPEC-PAT-034
export function pinnedLine(source: Rect, target: Rect, exit?: Point, entry?: Point): Line {
  const from = endAt(source, exit ?? facing(source, target, 'x'));
  const to = endAt(target, entry ?? facing(target, source, 'y'));
  const dx = middle(target, 'x') - middle(source, 'x');
  const dy = middle(target, 'y') - middle(source, 'y');
  const turns: Turn[] = [];
  // 中心がそろっているときは、もう一方の向きで決まる
  if (dx < 0 || (dx === 0 && dy < 0)) turns.push(MIRROR);
  if (dy < 0 || (dy === 0 && dx > 0)) turns.push(FLIP);
  if (needsSwap(turnAll(from, turns), turnAll(to, turns))) turns.push(SWAP);
  // どの直し方も、もう一度すると元に戻る
  const line = tidy(route(turnAll(from, turns), turnAll(to, turns)));
  return turns.reduceRight((points, turn) => points.map(turn), line);
}

/** 線の端。at は図形の縁の点、out は線が出ていく向き。 */
interface End {
  rect: Rect;
  at: Point;
  out: Point;
}

/** 置き方の直し方。点にも向きにも使える。 */
type Turn = (p: Point) => Point;
const MIRROR: Turn = ({ x, y }) => ({ x: -x, y });
const FLIP: Turn = ({ x, y }) => ({ x, y: -y });
const SWAP: Turn = ({ x, y }) => ({ x: y, y: x });

const turnAll = (end: End, turns: Turn[]): End => turns.reduce(turned, end);

function turned({ rect, at, out }: End, turn: Turn): End {
  const [p, q] = [turn(rect), turn({ x: right(rect), y: bottom(rect) })];
  const [x, y] = [Math.min(p.x, q.x), Math.min(p.y, q.y)];
  const [width, height] = [Math.abs(p.x - q.x), Math.abs(p.y - q.y)];
  return { rect: { x, y, width, height }, at: turn(at), out: turn(out) };
}

/** つなぐ位置を縁に寄せ、そこから出ていく向きを決める。角では上下、真ん中では右。 */
function endAt(rect: Rect, share: Point): End {
  const [dx, dy] = [share.x - 0.5, share.y - 0.5];
  const reach = Math.max(Math.abs(dx), Math.abs(dy)) * 2;
  const [fx, fy] = reach === 0 ? [0.5, 0] : [dx / reach, dy / reach];
  const at = { x: rect.x + rect.width * (0.5 + fx), y: rect.y + rect.height * (0.5 + fy) };
  const isUpright = Math.abs(fy) === 0.5;
  return { rect, at, out: isUpright ? { x: 0, y: Math.sign(fy) } : { x: Math.sign(fx), y: 0 } };
}

const sideOf = ({ out }: End): Side =>
  out.x > 0 ? 'right' : out.x < 0 ? 'left' : out.y < 0 ? 'up' : 'down';

const middle = (r: Rect, key: 'x' | 'y') => (key === 'x' ? r.x + r.width / 2 : r.y + r.height / 2);

/** 縦に離れていて、間を横に抜けるか。 */
function needsSwap(from: End, to: End): boolean {
  if (to.rect.y < bottom(from.rect)) return false;
  if (to.rect.x < right(from.rect)) return true;
  return ['down', 'left'].includes(sideOf(from)) && ['up', 'right'].includes(sideOf(to));
}

/** 相手が右下にあり、左右に離れているときの線。 */
function route(source: End, target: End): Line {
  const [from, to] = [sideOf(source), sideOf(target)];
  const { rect: s, at: start } = source;
  const { rect: t, at: goal } = target;
  // 相手と反対を向いた端は、10 進んでから回り込む
  const first = from === 'left' ? s.x - STUB : start.x;
  const last = to === 'right' ? right(t) + STUB : goal.x;
  const head = [start, { x: first, y: start.y }];
  const tail = [{ x: last, y: goal.y }, goal];

  const level = sharedLevel(s, t, from, to, start.y, goal.y);
  if (level !== undefined) return [...head, { x: first, y: level }, { x: last, y: level }, ...tail];

  // 1 つの高さでは済まないので、2 つの図形の間で高さを変える
  const under = bottom(s) + STUB;
  const leave = from === 'right' ? start.y : from === 'up' ? s.y - STUB : under;
  const arrive =
    to === 'left' ? goal.y : to === 'down' ? Math.max(under, bottom(t) + STUB) : t.y - STUB;
  const gap = t.x - right(s);
  const isNarrow = gap < STUB * 2;
  const lane = isNarrow ? right(s) + STUB : right(s) + gap / 2;
  const line = [...head, { x: first, y: leave }, { x: lane, y: leave }];

  // 間が狭いと、両端から 10 ずつ進んだところが行き違うので、始点の図形を過ぎてから乗り換える
  const isPast = to === 'left' && from !== 'down' && !(from === 'right' && goal.y <= under);
  if (isNarrow && (to === 'down' || isPast)) {
    const apart = t.y - bottom(s);
    const y = apart >= STUB * 2 ? bottom(s) + apart / 2 : under;
    line.push({ x: lane, y }, { x: t.x - STUB, y }, { x: t.x - STUB, y: arrive });
  } else line.push({ x: lane, y: arrive });
  return [...line, { x: last, y: arrive }, ...tail];
}

/** 間で高さを変えずに、両端をつなげる高さ。なければ undefined。 */
function sharedLevel(
  s: Rect,
  t: Rect,
  from: Side,
  to: Side,
  start: number,
  goal: number,
): number | undefined {
  const [over, under] = [s.y - STUB, bottom(s) + STUB];
  const [above, below] = [t.y - STUB, bottom(t) + STUB];
  const isOver = to === 'up' || to === 'right';
  if (from === 'right') {
    if (to === 'left') return start === goal ? start : undefined;
    return (isOver ? start <= above : start >= below) ? start : undefined;
  }
  if (from === 'up') {
    if (to === 'left') return goal <= over ? goal : undefined;
    if (!isOver) return undefined;
    // 高さの差が小さければ、始点の側だけで決まる
    return to === 'right' && above < over - STUB * 2 ? above : over;
  }
  if (to === 'left') return goal >= under ? goal : undefined;
  if (isOver) return above >= under ? under : undefined;
  return from === 'down' ? Math.max(under, below) : below;
}

/** 相手に向いた辺の中央（0〜1）。縦にも横にも離れていれば first の向き、離れていなければ上下の辺を選ぶ。 */
function facing(r: Rect, other: Rect, first: 'x' | 'y'): Point {
  const isApart = {
    x: right(r) < other.x || right(other) < r.x,
    y: bottom(r) < other.y || bottom(other) < r.y,
  };
  const second = first === 'x' ? 'y' : 'x';
  const key = isApart[first] ? first : isApart[second] ? second : 'y';
  const side = middle(r, key) < middle(other, key) ? 1 : 0;
  return key === 'x' ? { x: side, y: 0.5 } : { x: 0.5, y: side };
}
