import type { Cell, DrawioFile, Point } from './drawio';
import { labelToText, replaceLabel } from './label';
import type { EndLabel } from './model';
import type { Line } from './router';
import { drawnLines } from './wiring';

/** 線の中央（0）から端（±1）までのうち、ここより外にあるラベルを、端のラベルとみなす。 */
const NEAR_END = 0.5;
/** Draw.io のパレットの、端のラベルと同じ。inheritText は、文字の大きさや色を矢印に合わせる。 */
const STYLE = 'edgeLabel;resizable=0;html=1;inheritText=1;';

export const hasText = (cell: Cell) => labelToText(cell.label, cell.isHtml) !== '';

export interface EdgeLabels {
  /** 中央のラベルを持つもの。線そのものか、線の上に 1 つだけ置いたラベル。 */
  center: Cell;
  sourceLabel?: Cell;
  targetLabel?: Cell;
  /** テキストで表せないラベルの数。 */
  hidden: number;
}

/** 線のラベルを、中央と両端に分ける。同じ端に 2 つ以上あれば、いちばん端に近いものを選ぶ。 */
// @trace SPEC-EXT-007 SPEC-EXT-017
export function labelsOf(file: DrawioFile, edge: Cell): EdgeLabels {
  const all = file
    .children(edge.id)
    .filter((c) => c.isVertex && hasText(c))
    .map((cell) => ({ cell, at: cell.rect.x }));
  const middle = all.filter(({ at }) => Math.abs(at) < NEAR_END);
  const isOnLine = !hasText(edge) && middle.length === 1;
  const labels: EdgeLabels = {
    center: isOnLine ? (middle[0]?.cell as Cell) : edge,
    hidden: 0,
  };
  const outward = [...all].sort((a, b) => Math.abs(b.at) - Math.abs(a.at));
  const source = outward.find(({ at }) => at <= -NEAR_END)?.cell;
  const target = outward.find(({ at }) => at >= NEAR_END)?.cell;
  if (source) labels.sourceLabel = source;
  if (target) labels.targetLabel = target;
  labels.hidden = all.length - [isOnLine, source, target].filter(Boolean).length;
  return labels;
}

/** 端のラベルを足す。位置は、線の道筋が決まってから alignEnds で決める。 */
// @trace SPEC-PAT-036
export function addEnd(file: DrawioFile, edge: Cell, end: EndLabel, text: string): Cell {
  const { value } = replaceLabel('', text, true);
  return file.addLabel(edge, value, STYLE, end === 'sourceLabel' ? -1 : 1);
}

/** 足したラベルを、端の図形と線に重ならない側に置く。 */
// @trace SPEC-PAT-036
export function alignEnds(file: DrawioFile, labels: Iterable<Cell>): void {
  const added = [...labels];
  if (added.length === 0) return;
  const drawn = new Map([...drawnLines(file)].map(([edge, line]) => [edge.id, line]));
  for (const label of added) {
    const line = drawn.get(label.ref('parent') ?? '');
    label.style = `${STYLE}${sideOf(line, label.rect.x < 0)}`;
  }
}

/** 道筋の変わった線で、寄せ方を人が変えていない端のラベルだけを、置き直す。 */
// @trace SPEC-PAT-040
export function realignEnds(file: DrawioFile, edges: Iterable<Cell>): void {
  const isOwn = ({ style }: Cell) =>
    style.startsWith(STYLE) &&
    /^align=(left|right);verticalAlign=(top|bottom);$/.test(style.slice(STYLE.length));
  alignEnds(
    file,
    [...edges].flatMap((edge) => file.children(edge.id).filter(isOwn)),
  );
}

/** 図形から出ていく向きに合わせた、文字の寄せ方。 */
function sideOf(line: Line | undefined, isSource: boolean): string {
  const [from, to] = (isSource ? line?.slice(0, 2) : line?.slice(-2).reverse()) ?? [];
  const [dx, dy] = from && to ? toward(from, to) : [isSource ? 1 : -1, 0];
  if (Math.abs(dy) > Math.abs(dx)) {
    return `align=left;verticalAlign=${dy > 0 ? 'top' : 'bottom'};`;
  }
  return `align=${dx < 0 ? 'right' : 'left'};verticalAlign=bottom;`;
}

const toward = (a: Point, b: Point): [number, number] => [b.x - a.x, b.y - a.y];
