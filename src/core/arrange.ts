import type { Cell, DrawioFile, Point, Rect } from './drawio';
import { realignEnds } from './ends';
import { readDiagram } from './extract';
import { findJoints, type Joint } from './joint';
import {
  arrange,
  fitGroup,
  footprint,
  GAP_Y,
  header,
  type Link,
  MARGIN,
  PADDING,
  PAGE_ORIGIN,
} from './layout';
import { isLoose } from './model';
import { hasFlag, styleValue, withoutStyles } from './style';
import { isLocked, wire } from './wiring';

/** つなぐ位置の固定。図形の並びが変わると、合わなくなる。 */
const PINS = ['exit', 'entry'].flatMap((end) =>
  ['X', 'Y', 'Dx', 'Dy', 'Perimeter'].map((name) => end + name),
);

/**
 * ページの図形を、新しく作ったときと同じ規則で並べ直し、矢印を引き直す。
 * 図形の位置が 1 つも変わらなければ、矢印にも触らずに false を返す。
 */
// @trace SPEC-PAT-040
export function rearrange(file: DrawioFile): boolean {
  const { diagram, cards } = readDiagram(file);
  const joints = findJoints(file);
  const balls = new Set(joints.map((j) => j.ball.id));
  const before = new Map([...file.cells.values()].map((c) => [c, c.rect]));
  const origins = new Map([...file.cells.values()].map((c) => [c, file.absolute(c)]));

  const isGroup = (cell: Cell) =>
    !cards.has(cell.id) &&
    !cell.isCollapsed &&
    // 中身の並びが決まっているものと、Draw.io でまとめた図形は、1 つの絵として扱う
    styleValue(cell.style, 'childLayout') === undefined &&
    !hasFlag(cell.style, 'group');
  /** 入れ物（ページは ''）ごとの、並べる単位になる図形。 */
  const boxes = new Map<string, Cell[]>();
  const collect = (box: string, kids: Cell[]) => {
    const shown = kids.filter(
      (c) => c.isVertex && c.isVisible && !c.isRelative && !balls.has(c.id) && !file.isOnEdge(c),
    );
    // 内側から先に並べる
    for (const c of shown) if (isGroup(c)) collect(c.id, file.children(c.id));
    if (shown.length > 0) boxes.set(box, shown);
  };
  collect('', topLevel(file));

  const linked = new Set(
    diagram.edges.flatMap((e) => [pair(e.source, e.target), pair(e.target, e.source)]),
  );
  const canCarry = (under: Cell, cell: Cell) =>
    !boxes.has(under.id) && !cards.has(under.id) && !linked.has(pair(under.id, cell.id));
  const units = new Map<string, { box: string; carrier: Cell }>();
  for (const [box, kids] of boxes) {
    for (const [cell, carrier] of carriers(kids, canCarry)) units.set(cell.id, { box, carrier });
  }
  /** box の中で、その端を持つ図形。外にあれば null。 */
  const lift = (id: string, box: string): string | null => {
    for (let c = file.cells.get(id); c; c = file.cells.get(c.ref('parent') ?? '')) {
      const unit = units.get(c.id);
      if (unit?.box === box) return unit.carrier.id;
    }
    return null;
  };

  for (const [box, kids] of boxes) {
    const group = file.cells.get(box);
    const links = diagram.edges
      .filter((e) => !isLoose(e))
      .map((e): Link => ({ source: lift(e.source, box), target: lift(e.target, box) }))
      .filter((l) => l.source !== l.target);
    const left = group ? PADDING : PAGE_ORIGIN;
    arrangeIn(file, kids, units, links, { x: left, y: left + (group ? header(group) : 0) });
    if (group && !isLocked(file, group)) fitGroup(group, kids);
  }

  const isChanged = (cell: Cell) => {
    const [a, b] = [before.get(cell) as Rect, cell.rect];
    return (['x', 'y', 'width', 'height'] as const).some((k) => Math.abs(a[k] - b[k]) > 0.01);
  };
  if (![...units.keys()].some((id) => isChanged(file.cells.get(id) as Cell))) return false;
  const shiftOf = (cell: Cell | undefined): Point => {
    if (!cell?.isVertex) return { x: 0, y: 0 };
    const [a, b] = [origins.get(cell) as Rect, file.absolute(cell)];
    return { x: b.x - a.x, y: b.y - a.y };
  };
  redraw(file, joints, units, shiftOf);
  return true;
}

/** レイヤーに直接置いた図形。レイヤーは重なって見えるので、まとめて並べる。 */
function topLevel(file: DrawioFile): Cell[] {
  return [...file.cells.values()].filter((c) => {
    const parent = file.cells.get(c.ref('parent') ?? '');
    return parent !== undefined && !parent.isVertex && !parent.isEdge && parent.isVisible;
  });
}

const pair = (a: string, b: string) => JSON.stringify([a, b]);

/** 図形ごとの、それを載せている図形。載っていなければ、その図形自身。 */
function carriers(kids: Cell[], canCarry: (under: Cell, cell: Cell) => boolean): Map<Cell, Cell> {
  const boxes = kids.map((cell) => ({ cell, rect: cell.rect }));
  const area = (r: Rect) => r.width * r.height;
  return new Map(
    boxes.map(({ cell, rect }, i) => {
      // 後に書かれているほど、手前に描かれる
      const under = boxes
        .slice(0, i)
        .filter(
          (o) => area(o.rect) > area(rect) && contains(o.rect, rect) && canCarry(o.cell, cell),
        )
        .sort((a, b) => area(b.rect) - area(a.rect));
      return [cell, under[0]?.cell ?? cell];
    }),
  );
}

type Units = ReadonlyMap<string, { box: string; carrier: Cell }>;

/** 1 つの入れ物の中を並べる。鍵をかけた図形は動かさず、重なるなら、その下に並べる。 */
function arrangeIn(file: DrawioFile, kids: Cell[], units: Units, links: Link[], at: Point): void {
  const carrierOf = (cell: Cell) => units.get(cell.id)?.carrier as Cell;
  const isFixed = (cell: Cell) => isLocked(file, cell) || isLocked(file, carrierOf(cell));
  const free = kids.filter((c) => carrierOf(c) === c && !isFixed(c));
  if (free.length === 0) return;
  const riders = kids.filter((c) => carrierOf(c) !== c && !isFixed(c));
  const before = new Map(free.map((c) => [c, c.rect]));

  const ids = new Set(free.map((c) => c.id));
  const known = (id: string | null) => id === null || ids.has(id);
  arrange(
    free,
    links.filter((l) => known(l.source) && known(l.target)),
    at.x,
    at.y,
  );
  const fixed = kids.filter(isFixed).map(footprint);
  if (free.some((c) => fixed.some((r) => isNear(footprint(c), r)))) {
    const down = Math.max(...fixed.map((r) => r.y + r.height)) + GAP_Y - at.y;
    for (const c of free) c.rect = { ...c.rect, y: c.rect.y + Math.max(0, down) };
  }
  for (const rider of riders) {
    const [from, to] = [before.get(carrierOf(rider)) as Rect, carrierOf(rider).rect];
    const r = rider.rect;
    rider.rect = { ...r, x: r.x + to.x - from.x, y: r.y + to.y - from.y };
  }
}

/** 図形を並べ直した後で、接続の丸を置き直し、矢印を引き直す。色や線の種類は変えない。 */
function redraw(
  file: DrawioFile,
  joints: Joint[],
  units: Units,
  shiftOf: (cell: Cell | undefined) => Point,
): void {
  /** その端が載っている、いちばん内側の単位。 */
  const unitOf = (id: string | null) => {
    for (let c = file.cells.get(id ?? ''); c; c = file.cells.get(c.ref('parent') ?? '')) {
      const unit = units.get(c.id);
      if (unit) return unit.carrier;
    }
    return undefined;
  };
  const free = (cell: Cell) => !isLocked(file, cell);
  const movable = joints.filter((j) => j.cells.every(free));
  const halves = new Set(joints.flatMap((j) => j.cells));
  const loose = new Set<Cell>();
  for (const edge of file.cells.values()) {
    if (!edge.isEdge || halves.has(edge) || !free(edge)) continue;
    const [source, target] = [unitOf(edge.ref('source')), unitOf(edge.ref('target'))];
    if (!source || !target) continue;
    if (source !== target) {
      loose.add(edge);
      continue;
    }
    // 同じ図形に載せたものどうしの線は、形を保って一緒に動かす
    const [by, own] = [shiftOf(source), shiftOf(file.cells.get(edge.ref('parent') ?? ''))];
    if (by.x !== own.x || by.y !== own.y) edge.shiftPoints(by.x - own.x, by.y - own.y);
  }
  for (const edge of [...loose, ...movable.flatMap((j) => [j.required, j.provided])]) {
    edge.clearPoints();
    edge.style = withoutStyles(edge.style, PINS);
  }
  const waiting = new Set(movable);
  for (const joint of movable) {
    const isClear = joint.replace(waiting);
    waiting.delete(joint);
    if (!isClear) for (const half of [joint.required, joint.provided]) loose.add(half);
  }
  wire(file, loose);
  realignEnds(file, loose);
}

const contains = (outer: Rect, inner: Rect) =>
  outer.x <= inner.x &&
  outer.y <= inner.y &&
  outer.x + outer.width >= inner.x + inner.width &&
  outer.y + outer.height >= inner.y + inner.height;

const isNear = (a: Rect, b: Rect) =>
  a.x < b.x + b.width + MARGIN &&
  b.x < a.x + a.width + MARGIN &&
  a.y < b.y + b.height + MARGIN &&
  b.y < a.y + a.height + MARGIN;
