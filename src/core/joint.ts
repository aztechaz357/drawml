import type { Cell, DrawioFile, Point, Rect } from './drawio';
import { labelToText } from './label';
import { canonical, type Diagram, type DiagramEdge, isJoint } from './model';
import { border, center } from './path';
import { grow, hits, isCrossing } from './router';
import {
  arrowOf,
  headOf,
  type Side,
  shapeOf,
  styleValue,
  swapHeads,
  withoutStyles,
  withStyles,
} from './style';
import { drawnLines } from './wiring';

/** Draw.io のパレットの「Lollipop Notation」と同じ形。 */
const BALL_STYLE =
  'ellipse;whiteSpace=wrap;html=1;align=center;aspect=fixed;fillColor=none;strokeColor=none;resizable=0;perimeter=centerPerimeter;rotatable=0;allowArrows=0;points=[];outlineConnect=1;';
const LINE_STYLE = 'rounded=0;orthogonalLoop=1;jettySize=auto;html=1;';
const REQUIRED_STYLE = `${LINE_STYLE}endArrow=halfCircle;endFill=0;endSize=6;strokeWidth=1;sketch=0;`;
const PROVIDED_STYLE = `${LINE_STYLE}endArrow=oval;endFill=0;sketch=0;sourcePerimeterSpacing=0;targetPerimeterSpacing=0;endSize=10;`;
const BALL_SIZE = 10;
const MAX_BALL_SIZE = 20;
/** 新しい丸と、ほかの図形や線との間隔。 */
const SPACE = 10;
/** 丸の場所を探すとき、2 つの図形を結ぶ線から横にずらす幅。近いほうから試す。 */
const OFFSETS = [0, ...[30, 60, 90, 120, 160, 200].flatMap((d) => [d, -d])];

/** ラベルを丸の外に出す指定。 */
const LABEL_OUTSIDE = [
  'verticalLabelPosition',
  'verticalAlign',
  'labelPosition',
  'align',
  'spacingLeft',
];

/** 要求インターフェースと提供インターフェースの接続。丸の図形 1 つと、そこへ向かう線 2 本からなる。 */
export class Joint {
  constructor(
    private readonly file: DrawioFile,
    readonly ball: Cell,
    readonly required: Cell,
    readonly provided: Cell,
  ) {}

  get id(): string {
    return this.ball.id;
  }
  get cells(): Cell[] {
    return [this.required, this.provided, this.ball];
  }
  /** 要求する側の図形の id。 */
  get source(): string {
    return this.required.ref(far(this.required, this.ball)) as string;
  }
  /** 提供する側の図形の id。 */
  get target(): string {
    return this.provided.ref(far(this.provided, this.ball)) as string;
  }
  get labelCell(): Cell {
    return this.cells.map((c) => labelOf(this.file, c)).find((c) => textOf(c) !== '') ?? this.ball;
  }
  get edge(): DiagramEdge {
    const label = textOf(this.labelCell);
    return { source: this.source, target: this.target, label, arrow: '-(o-' };
  }

  /** 線の道筋と丸の位置を変えずに、要求と提供を入れ替える。 */
  swap(): void {
    const { required, provided, ball } = this;
    const [a, b] = swapHeads(
      [required.style, near(required, ball)],
      [provided.style, near(provided, ball)],
    );
    required.style = a;
    provided.style = b;
  }

  /** 片方の端を、別の図形につなぎ替える。つなぎ替えた線を返す。 */
  connect(end: 'source' | 'target', id: string): Cell {
    const half = end === 'source' ? this.required : this.provided;
    half.setRef(far(half, this.ball), id);
    half.clearPoints();
    return half;
  }

  /** 両端の図形が動いた後で、丸を置き直す。waiting は、まだ置き直していない接続。まっすぐ引けるかを返す。 */
  // @trace SPEC-PAT-040
  replace(waiting: ReadonlySet<Joint>): boolean {
    const { file, ball } = this;
    const ignored = new Set([...waiting].flatMap((j) => j.cells));
    const { spot, isClear } = findSpot(file, this.source, this.target, ignored);
    const { width, height } = ball.rect;
    const parent = file.cells.get(ball.ref('parent') ?? '');
    const origin = parent?.isVertex ? file.absolute(parent) : { x: 0, y: 0 };
    ball.rect = {
      x: Math.round(spot.x - width / 2) - origin.x,
      y: Math.round(spot.y - height / 2) - origin.y,
      width,
      height,
    };
    // 自分で外に出したラベルだけを、線の新しい向きに合わせる
    const isBeside = styleValue(ball.style, 'spacingLeft') === '6';
    const isBelow = styleValue(ball.style, 'verticalLabelPosition') === 'bottom';
    if (textOf(ball) !== '' && (isBeside || isBelow)) {
      ball.style = withoutStyles(ball.style, LABEL_OUTSIDE);
      this.placeLabelOutside();
    }
    return isClear;
  }

  /** 小さな丸の中には入らないので、ラベルを線と重なりにくい側の外に出す。 */
  placeLabelOutside(): void {
    const [a, b] = [this.source, this.target].map((id) =>
      center(this.file.absolute(this.file.cells.get(id) as Cell)),
    ) as [Point, Point];
    const isLevel = Math.abs(a.x - b.x) >= Math.abs(a.y - b.y);
    this.ball.style = withStyles(
      this.ball.style,
      isLevel
        ? { verticalLabelPosition: 'bottom', verticalAlign: 'top', whiteSpace: 'nowrap' }
        : { labelPosition: 'right', align: 'left', spacingLeft: '6', whiteSpace: 'nowrap' },
    );
  }
}

const near = (half: Cell, ball: Cell): Side => (half.ref('target') === ball.id ? 'end' : 'start');
const far = (half: Cell, ball: Cell) => (near(half, ball) === 'end' ? 'source' : 'target');
const textOf = (cell: Cell) => labelToText(cell.label, cell.isHtml);

/** ラベルを持つもの。線なら、線そのものか、線の上に 1 つだけ置いたラベル。 */
// @trace SPEC-EXT-007
function labelOf(file: DrawioFile, cell: Cell): Cell {
  if (!cell.isEdge || cell.label !== '') return cell;
  const labels = file.children(cell.id).filter((c) => c.isVertex && c.label !== '');
  return labels.length === 1 ? (labels[0] as Cell) : cell;
}

/** 1 行で表せる接続を、図から探す。 */
// @trace SPEC-EXT-010
export function findJoints(file: DrawioFile): Joint[] {
  const cells = [...file.cells.values()];
  const touching = new Map<string, Cell[]>();
  for (const edge of cells) {
    if (!edge.isEdge) continue;
    for (const id of new Set([edge.ref('source') ?? '', edge.ref('target') ?? ''])) {
      touching.set(id, [...(touching.get(id) ?? []), edge]);
    }
  }
  const joints = new Map<string, Joint>();
  for (const ball of cells) {
    const halves = touching.get(ball.id) ?? [];
    if (!ball.isVertex || halves.length !== 2 || !isBall(file, ball)) continue;
    const kindOf = (half: Cell) => {
      const side = near(half, ball);
      return arrowOf(half.style) === (side === 'end' ? '->' : '<-') && headOf(half.style, side);
    };
    const required = halves.find((h) => kindOf(h) === 'halfCircle');
    const provided = halves.find((h) => kindOf(h) === 'oval');
    if (!required || !provided) continue;
    const joint = new Joint(file, ball, required, provided);
    const ends = [joint.source, joint.target].map((id) => file.cells.get(id));
    if (!ends.every((c) => c?.isVertex && c !== ball && !file.isOnEdge(c))) continue;
    if (joint.cells.filter((c) => textOf(labelOf(file, c)) !== '').length > 1) continue;
    joints.set(ball.id, joint);
  }
  return [...joints.values()].filter((j) => !joints.has(j.source) && !joints.has(j.target));
}

function isBall(file: DrawioFile, cell: Cell): boolean {
  const { width, height } = cell.rect;
  return (
    Math.max(width, height) <= MAX_BALL_SIZE &&
    shapeOf(cell.style) === 'ellipse' &&
    !file.isOnEdge(cell) &&
    file.children(cell.id).length === 0
  );
}

const isPairOf = (joint: Joint) => (e: DiagramEdge) =>
  isJoint(e) && canonical(e).source === joint.source && canonical(e).target === joint.target;

/**
 * 丸を図形として書いた、前からのテキストなら、その丸の id を返す。
 * 同じ id を新しいノードに使っただけのときは、含めない。
 */
// @trace SPEC-PAT-025
export function writtenBalls(file: DrawioFile, text: Diagram): Set<string> {
  const ids = new Set(text.nodes.map((n) => n.id));
  const isWritten = (joint: Joint) => {
    const ends = [joint.source, joint.target];
    const isLinked = text.edges.some(
      (e) =>
        (e.source === joint.id && ends.includes(e.target)) ||
        (e.target === joint.id && ends.includes(e.source)),
    );
    return ids.has(joint.id) && (isLinked || !text.edges.some(isPairOf(joint)));
  };
  return new Set(
    findJoints(file)
      .filter(isWritten)
      .map((j) => j.id),
  );
}

/** 前回のテキストでの丸の書き方を、今のテキスト（balls にあれば図形、なければ 1 行）にそろえる。 */
// @trace SPEC-PAT-025
export function alignJoints(file: DrawioFile, diagram: Diagram, balls: Set<string>): Diagram {
  let { nodes, edges } = diagram;
  for (const joint of findJoints(file)) {
    const { id } = joint;
    const node = nodes.find((n) => n.id === id);
    if (balls.has(id) && !node) {
      const at = edges.findIndex(isPairOf(joint));
      if (at < 0) continue;
      const { source, target, label } = canonical(edges[at] as DiagramEdge);
      const labelOn = (cell: Cell) => (labelOf(file, cell) === joint.labelCell ? label : '');
      const parent = joint.ball.ref('parent');
      const isInGroup = nodes.some((n) => n.id === parent);
      nodes = [
        ...nodes,
        {
          id,
          label: labelOn(joint.ball),
          parent: isInGroup ? parent : null,
          group: false,
          shape: 'ellipse',
        },
      ];
      edges = edges.flatMap((e, i): DiagramEdge[] =>
        i !== at
          ? [e]
          : [
              { source, target: id, label: labelOn(joint.required), arrow: '->' },
              { source: target, target: id, label: labelOn(joint.provided), arrow: '->' },
            ],
      );
    } else if (!balls.has(id) && node) {
      const halves = edges.filter((e) => e.source === id || e.target === id);
      if (halves.length !== 2) continue;
      const [a, b] = halves.map((e) => (e.source === id ? e.target : e.source)) as [string, string];
      const isTurned =
        a !== joint.source && b !== joint.target && (a === joint.target || b === joint.source);
      const [source, target] = isTurned ? [b, a] : [a, b];
      const label = [node, ...halves].find((x) => x.label !== '')?.label ?? '';
      nodes = nodes.filter((n) => n !== node);
      edges = edges.flatMap((e): DiagramEdge[] => {
        if (e === halves[0]) return [{ source, target, label, arrow: '-(o-' }];
        return e === halves[1] ? [] : [e];
      });
    }
  }
  return { nodes, edges };
}

/**
 * 2 つの図形の間の空いたところに丸を置いて、つなぐ。
 * loose は、まっすぐ引くとほかの図形に当たるので、避ける折れ点が要る線。
 */
// @trace SPEC-PAT-024
export function addJoint(
  file: DrawioFile,
  source: string,
  target: string,
): { joint: Joint; loose: Cell[] } {
  let n = 1;
  while (file.cells.has(`interface-${n}`)) n++;
  const { spot, isClear } = findSpot(file, source, target);
  const rect = {
    x: Math.round(spot.x - BALL_SIZE / 2),
    y: Math.round(spot.y - BALL_SIZE / 2),
    width: BALL_SIZE,
    height: BALL_SIZE,
  };
  const ball = file.addVertex(`interface-${n}`, '', BALL_STYLE, file.defaultLayer, rect);
  const route = isClear ? '' : 'edgeStyle=orthogonalEdgeStyle;';
  const required = file.addEdge('', route + REQUIRED_STYLE, source, ball.id);
  const provided = file.addEdge('', route + PROVIDED_STYLE, target, ball.id);
  const joint = new Joint(file, ball, required, provided);
  return { joint, loose: isClear ? [] : [required, provided] };
}

/** ignored は、ないものとして探す図形と線。 */
function findSpot(
  file: DrawioFile,
  source: string,
  target: string,
  ignored: ReadonlySet<Cell> = new Set(),
): { spot: Point; isClear: boolean } {
  const [from, to] = [source, target].map((id) => file.absolute(file.cells.get(id) as Cell)) as [
    Rect,
    Rect,
  ];
  // 端を囲むグループや背景は、避けない
  const obstacles = [...file.cells.values()]
    .filter((c) => c.isVertex && !file.isOnEdge(c) && !ignored.has(c))
    .map((cell) => ({ cell, rect: file.absolute(cell) }))
    .filter(({ rect }) => !isInside(center(from), rect) && !isInside(center(to), rect));
  const shapes = obstacles.map((o) => o.rect);
  // 線は、ほかのグループの枠をまたいでよい
  const walls = obstacles
    .filter(({ cell }) => !file.children(cell.id).some((c) => c.isVertex))
    .map((o) => o.rect);
  const lines = [...drawnLines(file)].flatMap(([edge, line]) => (ignored.has(edge) ? [] : [line]));
  const [a, b] = [border(from, center(to)), border(to, center(from))];
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const along = length > 0 ? { x: (b.x - a.x) / length, y: (b.y - a.y) / length } : { x: 1, y: 0 };
  const candidates = OFFSETS.flatMap((off) =>
    [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8].map((at) => ({
      x: a.x + (b.x - a.x) * at - along.y * off,
      y: a.y + (b.y - a.y) * at + along.x * off,
    })),
  );
  const isFree = (p: Point) => {
    const around = grow({ ...p, width: 0, height: 0 }, BALL_SIZE / 2 + SPACE);
    return (
      ![...shapes, from, to].some((r) => isInside(p, grow(r, BALL_SIZE / 2 + SPACE))) &&
      !lines.some((l) => hits(l, around))
    );
  };
  const isClear = (p: Point) =>
    [from, to].every((end) => !walls.some((r) => isCrossing(border(end, p), p, r)));
  const spot =
    candidates.find((p) => isFree(p) && isClear(p)) ??
    candidates.find(isFree) ??
    (candidates[0] as Point);
  return { spot, isClear: isClear(spot) };
}

const isInside = (p: Point, r: Rect) =>
  p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
