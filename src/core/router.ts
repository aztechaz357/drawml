import type { Point, Rect } from './drawio';

/** 折れ線。両端は図形の縁、途中は折れ点。 */
export type Line = Point[];

export interface Around {
  /** 先に引いた線。重ならないように、離して引く。 */
  lines?: Line[];
  /** 通れるが、なるべく通らない場所。グループの見出しなど。 */
  soft?: Rect[];
  /** 端が図形の決まった位置に固定されているとき、その位置（0〜1）。 */
  exit?: Point | undefined;
  entry?: Point | undefined;
}

/** 図形との間隔。広いほうで通れないか、大きく遠回りになるなら、狭いほうを使う。 */
const WIDE = 20;
const NARROW = 10;
const NARROW_COST = 80;
/** 最初に探す範囲。両端からこれだけ外側まで。 */
const REGION = 200;
const BEND_COST = 60;
const CROSS_COST = 40;
/** 辺の中央から外れた位置に付ける費用。 */
const OFF_CENTER_COST = 15;
/** ほかの線と重なる長さ、見出しを通る長さの 1 あたりに足す費用。 */
const OVERLAP_COST = 3;
const SOFT_COST = 4;
/** 並んで走る線の間隔と、重なっているとみなす間隔。 */
const LINE_GAP = 12;
const LINE_TOUCH = 6;

const right = (r: Rect) => r.x + r.width;
const bottom = (r: Rect) => r.y + r.height;

/** 縦か横の線が図形の中を通るか。縁に触れるだけなら通らない。 */
function crosses(p: Point, q: Point, r: Rect): boolean {
  return (
    Math.min(p.x, q.x) < right(r) &&
    Math.max(p.x, q.x) > r.x &&
    Math.min(p.y, q.y) < bottom(r) &&
    Math.max(p.y, q.y) > r.y
  );
}

/** まっすぐな線（斜めもある）が図形の中を通るか。縁に触れるだけなら通らない。 */
export function isCrossing(p: Point, q: Point, r: Rect): boolean {
  let [enter, leave] = [0, 1];
  for (const [from, by, low, high] of [
    [p.x, q.x - p.x, r.x, r.x + r.width],
    [p.y, q.y - p.y, r.y, r.y + r.height],
  ] as const) {
    if (by === 0) {
      if (from <= low || from >= high) return false;
      continue;
    }
    const [a, b] = [(low - from) / by, (high - from) / by];
    enter = Math.max(enter, Math.min(a, b));
    leave = Math.min(leave, Math.max(a, b));
  }
  return enter < leave;
}

export function hits(line: Line, r: Rect): boolean {
  return line.some((q, i) => i > 0 && isCrossing(line[i - 1] as Point, q, r));
}

export function grow(r: Rect, by: number): Rect {
  return { x: r.x - by, y: r.y - by, width: r.width + by * 2, height: r.height + by * 2 };
}

/** 折れ点のない線を Draw.io が引くときの形。 */
// @trace SPEC-PAT-015
export function autoLine(source: Rect, target: Rect): Line {
  const s = { x: source.x + source.width / 2, y: source.y + source.height / 2 };
  const t = { x: target.x + target.width / 2, y: target.y + target.height / 2 };
  const beside = source.y <= bottom(target) && target.y <= bottom(source);
  const stacked = source.x <= right(target) && target.x <= right(source);
  if (stacked) {
    const down = s.y <= t.y;
    const from = { x: s.x, y: down ? bottom(source) : source.y };
    const to = { x: t.x, y: down ? target.y : bottom(target) };
    const y = (from.y + to.y) / 2;
    return tidy([from, { x: from.x, y }, { x: to.x, y }, to]);
  }
  const from = { x: s.x <= t.x ? right(source) : source.x, y: s.y };
  if (beside) {
    const to = { x: s.x <= t.x ? target.x : right(target), y: t.y };
    const x = (from.x + to.x) / 2;
    return tidy([from, { x, y: from.y }, { x, y: to.y }, to]);
  }
  return [from, { x: t.x, y: s.y }, { x: t.x, y: s.y <= t.y ? target.y : bottom(target) }];
}

/** つなぐ位置が決まっていて、折れ点のない線を Draw.io が引くときの形。すき間があれば、その真ん中を通る。 */
// @trace SPEC-PAT-034
export function pinnedLine(source: Rect, target: Rect, exit?: Point, entry?: Point): Line {
  const space = { region: undefined, obstacles: [], segments: [], soft: [] };
  const pins = {
    exit: exit ?? facing(source, target, 'x'),
    entry: entry ?? facing(target, source, 'y'),
  };
  const line = findPath(source, target, space, pins, NARROW);
  if (!line) return autoLine(source, target);
  for (let i = 1; i + 2 < line.length; i++) {
    const [a, b, c, d] = line.slice(i - 1, i + 3) as [Point, Point, Point, Point];
    const [key, size] = b.x === c.x ? (['x', 'width'] as const) : (['y', 'height'] as const);
    // 同じ向きに進む 2 本をつなぐところだけが、すき間を横切る
    if (Math.sign(b[key] - a[key]) !== Math.sign(d[key] - c[key])) continue;
    const [low, high] = source[key] < target[key] ? [source, target] : [target, source];
    const [from, to] = [low[key] + low[size], high[key]];
    if (from >= to) continue;
    line[i] = { ...b, [key]: (from + to) / 2 };
    line[i + 1] = { ...c, [key]: (from + to) / 2 };
  }
  return line;
}

/** 相手に向いた辺の中央（0〜1）。縦にも横にも離れていれば、first の向きの辺を選ぶ。 */
function facing(r: Rect, other: Rect, first: 'x' | 'y'): Point {
  const isApart = {
    x: right(r) < other.x || right(other) < r.x,
    y: bottom(r) < other.y || bottom(other) < r.y,
  };
  const key = isApart[first] ? first : first === 'x' ? 'y' : 'x';
  return key === 'x' ? { x: r.x < other.x ? 1 : 0, y: 0.5 } : { x: 0.5, y: r.y < other.y ? 1 : 0 };
}

/** 図形を避けて、縦と横だけでつなぐ。通れるところがなければ undefined。 */
// @trace SPEC-PAT-013 SPEC-PAT-014
export function routeLine(
  source: Rect,
  target: Rect,
  obstacles: Rect[],
  around: Around = {},
): Line | undefined {
  // 大きな図でも速いように、まず両端の周りだけで探す
  const near = grow(union(source, target), REGION);
  return (
    within(near, source, target, obstacles, around) ??
    within(undefined, source, target, obstacles, around)
  );
}

/** region の中だけを通る道。 */
function within(
  region: Rect | undefined,
  source: Rect,
  target: Rect,
  all: Rect[],
  around: Around,
): Line | undefined {
  const meets = (p: Point, q: Point) => region === undefined || crosses(p, q, region);
  const touches = (r: Rect) => meets(r, { x: right(r), y: bottom(r) });
  const obstacles = all.filter((r) => touches(grow(r, WIDE)));
  const segments = (around.lines ?? [])
    .flatMap((l) => l.slice(1).map((q, i): Segment => [l[i] as Point, q]))
    .filter(([p, q]) => meets(p, q));
  const space = { region, obstacles, segments, soft: (around.soft ?? []).filter(touches) };
  const search = (clearance: number) => findPath(source, target, space, around, clearance);
  const wide = search(WIDE);
  const narrow = search(NARROW);
  if (!wide || !narrow) return wide ?? narrow;
  const cost = (line: Line) => lineLength(line) + line.length * BEND_COST;
  return cost(narrow) + NARROW_COST < cost(wide) ? narrow : wide;
}

type Segment = readonly [Point, Point];

/** 探す場所にあるもの。 */
interface Space {
  region: Rect | undefined;
  obstacles: Rect[];
  segments: Segment[];
  soft: Rect[];
}

/** 図形の縁で線がつながる点と、そこからまっすぐ外へ出た点。 */
interface Port {
  at: Point;
  out: Point;
  horizontal: boolean;
  cost: number;
}

function ports(r: Rect, clearance: number, fixed: Point | undefined): Port[] {
  const port = (fx: number, fy: number, dx: number, dy: number): Port => {
    const at = { x: Math.round(r.x + r.width * fx), y: Math.round(r.y + r.height * fy) };
    const out = { x: at.x + dx * clearance, y: at.y + dy * clearance };
    const along = dx === 0 ? fx : fy;
    return { at, out, horizontal: dx !== 0, cost: along === 0.5 ? 0 : OFF_CENTER_COST };
  };
  const spots = fixed ? [] : [0.5, 0.25, 0.75];
  const on = (x: number | undefined, y: number | undefined) =>
    fixed && (x === undefined || fixed.x === x) && (y === undefined || fixed.y === y);
  return [
    ...(on(0, undefined) ? [fixed?.y as number] : spots).map((f) => port(0, f, -1, 0)),
    ...(on(1, undefined) ? [fixed?.y as number] : spots).map((f) => port(1, f, 1, 0)),
    ...(on(undefined, 0) ? [fixed?.x as number] : spots).map((f) => port(f, 0, 0, -1)),
    ...(on(undefined, 1) ? [fixed?.x as number] : spots).map((f) => port(f, 1, 0, 1)),
  ];
}

interface State {
  x: number;
  y: number;
  horizontal: boolean;
  cost: number;
  /** ゴールまでの見込みを足した費用。 */
  total: number;
  from?: State;
  /** 最初の点なら、出てきた端。 */
  port?: Port;
  /** ゴールなら、入った端。 */
  goal?: Port;
}

/** 図形の縁や端に沿った格子の上で、費用が最も小さい道を探す（A*）。 */
function findPath(
  source: Rect,
  target: Rect,
  { region, obstacles, segments, soft }: Space,
  { exit, entry }: Around,
  clearance: number,
): Line | undefined {
  const others = obstacles.map((r) => grow(r, clearance));
  const walls = [...others, grow(source, clearance), grow(target, clearance)];
  const isFree = (p: Point, q: Point, among = walls) => !among.some((r) => crosses(p, q, r));
  const usable = (p: Port) => isFree(p.at, p.out, others);
  const starts = ports(source, clearance, exit).filter(usable);
  const goals = ports(target, clearance, entry).filter(usable);
  if (starts.length === 0 || goals.length === 0) return undefined;

  const ends = [...starts, ...goals].map((p) => p.out);
  const axis = (key: 'x' | 'y') => {
    const [other, size] = key === 'x' ? (['y', 'width'] as const) : (['x', 'height'] as const);
    const parallel = segments.filter(([p, q]) => p[key] === q[key] && p[other] !== q[other]);
    const values = [
      ...ends.map((p) => p[key]),
      ...walls.flatMap((r) => [Math.floor(r[key]), Math.ceil(r[key] + r[size])]),
      ...parallel.flatMap(([p]) => [p[key] - LINE_GAP, p[key] + LINE_GAP].map(Math.round)),
    ];
    const isInside = (v: number) =>
      region === undefined || (v >= region[key] && v <= region[key] + region[size]);
    return [...new Set(values)].filter(isInside).sort((a, b) => a - b);
  };
  const xs = axis('x');
  const ys = axis('y');
  const at = (s: State): Point => ({ x: xs[s.x] as number, y: ys[s.y] as number });
  const price = (p: Point, q: Point): number => {
    let cost = length(p, q);
    for (const r of soft) {
      if (crosses(p, q, r)) cost += overlap(p, q, [r, { x: right(r), y: bottom(r) }]) * SOFT_COST;
    }
    for (const s of segments) cost += touching(p, q, s);
    return cost;
  };
  const estimate = (p: Point) => Math.min(...goals.map((g) => length(p, g.out)));

  const queue = new Queue();
  const best = new Map<number, number>();
  const visit = (s: State) => {
    const key = (s.y * xs.length + s.x) * 2 + (s.horizontal ? 1 : 0);
    if (!s.goal && s.cost >= (best.get(key) ?? Number.POSITIVE_INFINITY)) return;
    if (!s.goal) best.set(key, s.cost);
    queue.push(s);
  };
  for (const port of starts) {
    if (!isFree(port.out, port.out)) continue;
    const cost = port.cost + price(port.at, port.out);
    const total = cost + estimate(port.out);
    const { horizontal, out } = port;
    visit({ x: xs.indexOf(out.x), y: ys.indexOf(out.y), horizontal, cost, total, port });
  }
  for (let s = queue.pop(); s; s = queue.pop()) {
    if (s.goal) return trace(s, at);
    const here = at(s);
    for (const goal of goals) {
      if (goal.out.x !== here.x || goal.out.y !== here.y) continue;
      const bend = goal.horizontal === s.horizontal ? 0 : BEND_COST;
      const cost = s.cost + bend + goal.cost + price(here, goal.at);
      visit({ ...s, cost, total: cost, from: s, goal });
    }
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const next = { x: xs[s.x + dx], y: ys[s.y + dy] };
      if (next.x === undefined || next.y === undefined) continue;
      const to = next as Point;
      if (!isFree(here, to)) continue;
      const horizontal = dx !== 0;
      const bend = horizontal === s.horizontal ? 0 : BEND_COST;
      const cost = s.cost + bend + price(here, to);
      const total = cost + estimate(to);
      visit({ x: s.x + dx, y: s.y + dy, horizontal, cost, total, from: s });
    }
  }
  return undefined;
}

function trace(end: State, at: (s: State) => Point): Line {
  const line = [(end.goal as Port).at];
  for (let s: State | undefined = end.from; s; s = s.from) {
    line.unshift(at(s));
    if (s.port) line.unshift(s.port.at);
  }
  return tidy(line);
}

/** 重なった点と、まっすぐな途中の点を除く。 */
function tidy(line: Line): Line {
  const result: Line = [];
  for (const p of line) {
    const [a, b] = [result.at(-2), result.at(-1)];
    if (b && b.x === p.x && b.y === p.y) continue;
    if (a && b && ((a.x === b.x && b.x === p.x) || (a.y === b.y && b.y === p.y))) result.pop();
    result.push(p);
  }
  return result;
}

/** ほかの線と重なる・交わるときの費用。 */
function touching(p: Point, q: Point, [s, t]: Segment): number {
  const isFlat = p.y === q.y;
  if (s.x !== t.x && s.y !== t.y) {
    return isCrossing(
      s,
      t,
      grow(union({ ...p, width: 0, height: 0 }, { ...q, width: 0, height: 0 }), 0.5),
    )
      ? CROSS_COST
      : 0;
  }
  if (isFlat !== (s.y === t.y)) {
    // 格子の点で 2 回数えないよう、進む先の端では数えない
    const [a, b, c] = isFlat ? [p.x, q.x, s.x] : [p.y, q.y, s.y];
    const [d, e, f] = isFlat ? [s.y, t.y, p.y] : [s.x, t.x, p.x];
    const within = c > Math.min(a, b) && c < Math.max(a, b);
    const meets = (within || c === a) && f > Math.min(d, e) && f < Math.max(d, e);
    return meets ? CROSS_COST : 0;
  }
  const apart = isFlat ? Math.abs(p.y - s.y) : Math.abs(p.x - s.x);
  return apart < LINE_TOUCH ? overlap(p, q, [s, t]) * OVERLAP_COST : 0;
}

/** 線の向きで見て、2 つの範囲が重なる長さ。 */
function overlap(p: Point, q: Point, [s, t]: Segment): number {
  const key = p.y === q.y ? 'x' : 'y';
  const start = Math.max(Math.min(p[key], q[key]), Math.min(s[key], t[key]));
  const end = Math.min(Math.max(p[key], q[key]), Math.max(s[key], t[key]));
  return Math.max(0, end - start);
}

function length(p: Point, q: Point): number {
  return Math.abs(p.x - q.x) + Math.abs(p.y - q.y);
}

/** 2 本の線が、重なって見える長さ。 */
export function sharedLength(a: Line, b: Line): number {
  let sum = 0;
  for (const [p, q] of segmentsOf(a)) {
    for (const [s, t] of segmentsOf(b)) {
      const key = p.y === q.y && s.y === t.y ? 'y' : p.x === q.x && s.x === t.x ? 'x' : undefined;
      if (key && Math.abs(p[key] - s[key]) < LINE_TOUCH) sum += overlap(p, q, [s, t]);
    }
  }
  return sum;
}

const segmentsOf = (line: Line): Segment[] =>
  line.slice(1).map((q, i): Segment => [line[i] as Point, q]);

/** 間隔をあけて並べる線の、いちばん狭い間隔。文字が重ならない広さ。 */
const LANE_MIN = 16;
/** 横に走る線は、文字の高さが収まれば足りる。縦に走る線は、文字の幅が要るので広くとる。 */
const LANE_WIDE = { x: 60, y: 30 };
/** 図形の角から離す長さ。 */
const CORNER = 6;

/**
 * 向かい合う 2 つの図形の間に、count 本のまっすぐな線を離して引く。向きは source から target。
 * others は、すでにある線。入りきらないか、向かい合っていなければ undefined。
 */
// @trace SPEC-PAT-038
export function lanes(
  source: Rect,
  target: Rect,
  others: Line[],
  count: number,
): Line[] | undefined {
  const isBeside = right(source) <= target.x || right(target) <= source.x;
  const isStacked = bottom(source) <= target.y || bottom(target) <= source.y;
  if (isBeside === isStacked) return undefined;
  const [along, across] = isBeside ? (['x', 'y'] as const) : (['y', 'x'] as const);
  const [length, breadth] = isBeside
    ? (['width', 'height'] as const)
    : (['height', 'width'] as const);
  const low = Math.max(source[across], target[across]) + CORNER;
  const high =
    Math.min(source[across] + source[breadth], target[across] + target[breadth]) - CORNER;

  const tracks: number[] = [];
  const taken = others.flatMap((line) =>
    segmentsOf(line).flatMap(([p, q]) => (p[across] === q[across] ? [p[across]] : [])),
  );
  if (taken.length === 0) {
    const gap = count > 1 ? Math.min(LANE_WIDE[across], (high - low) / (count - 1)) : 0;
    if (high < low || (count > 1 && gap < LANE_MIN)) return undefined;
    const first = (low + high - gap * (count - 1)) / 2;
    for (let i = 0; i < count; i++) tracks.push(Math.round(first + gap * i));
  } else {
    // 今ある線からいちばん離れたところを、1 本ずつ選ぶ
    for (let i = 0; i < count; i++) {
      const away = (v: number) => Math.min(...[...taken, ...tracks].map((t) => Math.abs(t - v)));
      let best = low;
      for (let v = low; v <= high; v++) if (away(v) > away(best)) best = v;
      if (high < low || away(best) < LANE_MIN) return undefined;
      tracks.push(Math.round(best));
    }
  }
  const forward = source[along] < target[along];
  const from = forward ? source[along] + source[length] : source[along];
  const to = forward ? target[along] : target[along] + target[length];
  return tracks.map((v) =>
    isBeside
      ? [
          { x: from, y: v },
          { x: to, y: v },
        ]
      : [
          { x: v, y: from },
          { x: v, y: to },
        ],
  );
}

export function lineLength(line: Line): number {
  return line.reduce((sum, q, i) => sum + length(line[i - 1] ?? q, q), 0);
}

function union(a: Rect, b: Rect): Rect {
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  const width = Math.max(right(a), right(b)) - x;
  return { x, y, width, height: Math.max(bottom(a), bottom(b)) - y };
}

/** 見込みの費用が小さい順に取り出す（二分ヒープ）。 */
class Queue {
  private readonly heap: State[] = [];

  push(state: State): void {
    const { heap } = this;
    let i = heap.push(state) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if ((heap[up] as State).total <= state.total) break;
      heap[i] = heap[up] as State;
      i = up;
    }
    heap[i] = state;
  }

  pop(): State | undefined {
    const { heap } = this;
    const top = heap[0];
    const last = heap.pop();
    if (!last || heap.length === 0) return top;
    let i = 0;
    for (;;) {
      let child = i * 2 + 1;
      if (child >= heap.length) break;
      if (child + 1 < heap.length) {
        if ((heap[child + 1] as State).total < (heap[child] as State).total) child++;
      }
      if ((heap[child] as State).total >= last.total) break;
      heap[i] = heap[child] as State;
      i = child;
    }
    heap[i] = last;
    return top;
  }
}
