/** 人が選べる形。Draw.io のスタイルとの対応は style.ts にある。 */
export const SHAPES = [
  'rect',
  'rounded',
  'ellipse',
  'diamond',
  'hexagon',
  'cylinder',
  'cloud',
  'actor',
  'document',
  'note',
  'text',
] as const;
/** AWS と Azure のアイコン。使える名前は icons.ts にある。 */
export type IconShape = `aws.${string}` | `azure.${string}`;
export type Shape = (typeof SHAPES)[number] | IconShape;

/** 矢印。ダッシュを 1 本足すと点線になる。 */
export const ARROWS = ['<-->', '<->', '-->', '<--', '---', '->', '<-', '--'] as const;
export type Arrow = (typeof ARROWS)[number];

export interface DiagramNode {
  id: string;
  label: string;
  /** 入っているグループの id。どこにも入っていなければ null。 */
  parent: string | null;
  group: boolean;
  /** 書いていないときは undefined（図の形を変えない）。 */
  shape?: Shape;
}

export interface DiagramEdge {
  source: string;
  target: string;
  label: string;
  arrow: Arrow;
}

export interface Diagram {
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

const ID_PART = '[\\p{L}\\p{N}_]+';
/** id。途中のハイフンは使えるが、矢印と紛れるので末尾と連続は使えない。 */
// @trace SPEC-DSL-005
export const ID_PATTERN = `${ID_PART}(?:-${ID_PART})*`;
