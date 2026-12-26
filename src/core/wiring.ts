import type { Cell, DrawioFile, Point, Rect } from './drawio';
import { header, labelBelow } from './layout';
import { fixedEnd, isBendable, pathOf } from './path';
import { grow, hits, type Line, lanes, lineLength, routeLine, sharedLength } from './router';
import { styleValue } from './style';

/** Draw.io に任せる線と図形の間に、最低限ほしい間隔。 */
const NEAR = 10;

/** 渡した線が図形に当たるか、同じ図形どうしをつなぐ線と重なるなら、避ける折れ点を付ける。ほかの線と図形は変えない。 */
// @trace SPEC-PAT-013 SPEC-PAT-014 SPEC-PAT-015 SPEC-PAT-038
export function wire(file: DrawioFile, edges: Iterable<Cell>): void {
  const todo = new Set(edges);
  if (todo.size === 0) return;
  const { drawn, obstaclesOf, bend, setLine } = survey(file);
  const isBlocked = (edge: Cell, line: Line) =>
    obstaclesOf(edge).some((r) => hits(line, grow(r, NEAR)));
  const able = [...todo].filter((edge) => drawn.has(edge) && isBendable(edge.style));
  const blocked = new Set(able.filter((edge) => isBlocked(edge, drawn.get(edge) as Line)));

  const crowded: Cell[] = [];
  for (const group of siblings([...drawn.keys()].filter((edge) => !blocked.has(edge)))) {
    const movable = group.filter((edge) => able.includes(edge));
    const fixed = group.filter((edge) => !movable.includes(edge));
    const overlapping = movable.filter((edge) =>
      group.some((e) => e !== edge && isOverlapping(drawn.get(e) as Line, drawn.get(edge) as Line)),
    );
    const [first] = overlapping;
    if (!first) continue;
    const { source, target } = endsOf(file, first) as Ends;
    const isPinned = overlapping.some(
      ({ style }) => fixedEnd(style, 'exit') ?? fixedEnd(style, 'entry'),
    );
    const others = fixed.map((edge) => drawn.get(edge) as Line);
    const lines = isPinned ? undefined : lanes(source, target, others, overlapping.length);
    if (lines && !lines.some((line) => isBlocked(first, line))) {
      overlapping.forEach((edge, i) => {
        const line = lines[i] as Line;
        const isSame = edge.ref('source') === first.ref('source');
        setLine(edge, isSame ? line : [...line].reverse());
      });
    } else {
      // 離して並べる幅がなければ、1 本を残して回り道をさせる
      const isFree = !others.some((line) => isOverlapping(line, drawn.get(first) as Line));
      crowded.push(...overlapping.slice(isFree ? 1 : 0));
    }
  }
  bend([...blocked, ...crowded]);
}

const isOverlapping = (a: Line, b: Line) => sharedLength(a, b) > NEAR;

/** 同じ 2 つの図形をつなぐ線を、向きによらずまとめる。1 本だけのものは除く。 */
function siblings(edges: Cell[]): Cell[][] {
  const groups = new Map<string, Cell[]>();
  for (const edge of edges) {
    const key = JSON.stringify([edge.ref('source'), edge.ref('target')].sort());
    groups.set(key, [...(groups.get(key) ?? []), edge]);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}

/**
 * 図形の上を通っている線だけに、避ける折れ点を付け直す。
 * 引き直した数と、上を通ったまま残した数を返す。except の線には触らない。
 */
// @trace SPEC-PAT-034 SPEC-PAT-039
export function reroute(
  file: DrawioFile,
  except: ReadonlySet<string> = new Set(),
): { moved: number; left: number } {
  const { drawn, isOver, bend } = survey(file);
  const over = [...drawn].flatMap(([edge, line]) =>
    !except.has(edge.id) && !isLocked(file, edge) && isOver(edge, line) ? [edge] : [],
  );
  const able = over.filter((e) => isBendable(e.style) && styleValue(e.style, 'curved') !== '1');
  const before = new Map(able.map((edge) => [edge, edge.points]));
  bend(able);
  const after = drawnLines(file);
  let moved = 0;
  for (const [edge, points] of before) {
    if (!isOver(edge, after.get(edge) as Line)) moved++;
    else if (points.length > 0) edge.points = points;
    else edge.clearPoints();
  }
  return { moved, left: over.length - moved };
}

/** 図形の上を通っている線の id。 */
export function crossingEdges(file: DrawioFile): Set<string> {
  const { drawn, isOver } = survey(file);
  return new Set([...drawn].flatMap(([edge, line]) => (isOver(edge, line) ? [edge.id] : [])));
}

/** 見えている図形と線を調べ、避けて引くための道具をそろえる。 */
function survey(file: DrawioFile) {
  const isHidden = hiddenIn(file);
  const shapes = [...file.cells.values()]
    .filter((c) => c.isVertex && !file.isOnEdge(c) && !isHidden(c))
    .map((cell) => ({ cell, rect: file.absolute(cell) }));
  const labels = shapes.flatMap(({ cell, rect }) => labelBelow(cell, rect) ?? []);
  const drawn = drawnLines(file);
  const among = (edge: Cell, rects: Rect[]) => {
    const { source, target } = endsOf(file, edge) as Ends;
    return rects.filter((r) => isBetween(r, source, target));
  };
  const rects = shapes.map((s) => s.rect);
  const obstaclesOf = (edge: Cell) => among(edge, [...rects, ...labels]);

  const setLine = (edge: Cell, line: Line) => {
    drawn.set(edge, line);
    const origin = originOf(file, edge);
    edge.points = bendsOf(line).map((p) => shift(p, origin, -1));
  };

  /** 避けて通る折れ点を付ける。 */
  const bend = (edges: Cell[]) => {
    const todo = new Set(edges);
    const lines = [...drawn].flatMap(([e, line]) => (todo.has(e) ? [] : [line]));
    const size = (e: Cell) => lineLength(drawn.get(e) as Line);
    // 短い線から決めると、長い線が外側を回り、交差が減る
    for (const edge of [...edges].sort((a, b) => size(a) - size(b))) {
      const { source, target } = endsOf(file, edge) as Ends;
      const soft = shapes
        .filter(({ rect }) => contains(rect, source) || contains(rect, target))
        .flatMap(({ cell, rect }) => frame(rect, header(cell)));
      const line = routeLine(source, target, obstaclesOf(edge), {
        lines,
        soft,
        exit: fixedEnd(edge.style, 'exit'),
        entry: fixedEnd(edge.style, 'entry'),
      });
      lines.push(line ?? (drawn.get(edge) as Line));
      if (line) setLine(edge, line);
    }
  };

  /** 線が図形の上を通っているか。 */
  const isOver = (edge: Cell, line: Line) => {
    const { source, target } = endsOf(file, edge) as Ends;
    return (
      among(edge, rects).some((r) => hits(line, grow(r, -1))) ||
      // 端の図形には、最初と最後の区間が触れていてよい
      [source, target].some((r) => hits(line.slice(1, -1), grow(r, -1)))
    );
  };
  return { drawn, obstaclesOf, isOver, bend, setLine };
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

/** 見えている線の、ページ上の道筋。 */
// @trace SPEC-PAT-016
export function drawnLines(file: DrawioFile): Map<Cell, Line> {
  const isHidden = hiddenIn(file);
  const result = new Map<Cell, Line>();
  for (const edge of file.cells.values()) {
    const ends = edge.isEdge && !isHidden(edge) ? endsOf(file, edge) : undefined;
    if (!ends) continue;
    const origin = originOf(file, edge);
    const points = edge.points.map((p) => shift(p, origin, 1));
    result.set(edge, pathOf({ ...ends, points, style: edge.style }));
  }
  return result;
}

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

/** Draw.io で、図形や線か、そのレイヤーに鍵をかけているか。 */
export function isLocked(file: DrawioFile, from: Cell): boolean {
  for (let cell: Cell | undefined = from; cell; cell = file.cells.get(cell.ref('parent') ?? '')) {
    if (styleValue(cell.style, 'locked') === '1') return true;
  }
  return false;
}

/** 線の位置の基準になる点。 */
export function originOf(file: DrawioFile, edge: Cell): Point {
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
