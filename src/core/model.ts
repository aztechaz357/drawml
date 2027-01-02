/** 人が選べる形。Draw.io のスタイルとの対応は style.ts にある。 */
export const SYSML = ['requirement', 'testCase', 'block'] as const;
export type SysmlShape = (typeof SYSML)[number];
/** 部品でできていて、1 つのノードとして読み書きする形。 */
export const CARDS = [...SYSML, 'class', 'table'] as const;
export type CardShape = (typeof CARDS)[number];
/** クラスの、属性と操作の間などの区切り線。 */
export const DIVIDER = '--';
/** データフロー図（DFD）の形。Draw.io の DFD のパレットにある、専用の図形。 */
export const DFD = [
  'dfd.store',
  'dfd.open_store',
  'dfd.store_id',
  'dfd.external',
  'dfd.start',
  'dfd.archive',
  'dfd.check',
  'dfd.loop',
] as const;
export const SHAPES = [
  ...CARDS,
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
  'start',
  'end',
  'package',
  'component',
  'subprocess',
  'parallelogram',
  'triangle',
  'manual_input',
  'double_ellipse',
  ...DFD,
] as const;
/** AWS と Azure のアイコンと、電気記号。使える名前は icons.ts にある。 */
export type IconShape = `aws.${string}` | `azure.${string}` | `electrical.${string}`;
export type Shape = (typeof SHAPES)[number] | IconShape;
/** 折りたたんだ図形に、形の後ろに付ける印。 */
// @trace SPEC-DSL-023
export const COLLAPSED = 'collapsed';
/** 塗りの色を書く印。@fill(red) か @fill(#0f62fe) と書く。 */
// @trace SPEC-DSL-025
export const FILL = 'fill';

/** SysML の要求図の関係。図では、点線の矢印に <<satisfy>> などのラベルを付ける。 */
// @trace SPEC-DSL-012
export const RELATIONS = ['satisfy', 'verify', 'deriveReqt', 'refine', 'trace', 'copy'] as const;
export type Relation = `-${(typeof RELATIONS)[number]}->`;
const RELATION_ARROWS = RELATIONS.map((kind): Relation => `-${kind}->`);

/** UML のクラスの関係。左から右へ読む（子 -inherit-> 親、全体 -compose-> 部分）。ラベルも付けられる。 */
// @trace SPEC-DSL-014
export const UML = ['inherit', 'realize', 'aggregate', 'compose'] as const;
export type UmlKind = (typeof UML)[number];
export type UmlArrow = `-${UmlKind}->` | `<-${UmlKind}-`;
const UML_ARROWS = UML.flatMap((kind): UmlArrow[] => [`-${kind}->`, `<-${kind}-`]);

/** ER 図の多重度。線の端に書く（顧客 1--0..* 注文）。長いものから試せるように並べる。 */
// @trace SPEC-DSL-016
export const COUNTS = ['0..*', '0..1', '1..*', '1..1', '1', '*'] as const;
export type Count = (typeof COUNTS)[number];
export type ErArrow = `${Count | ''}${'--' | '---'}${Count | ''}`;
export const ER_ARROWS = (['', ...COUNTS] as const).flatMap((start) =>
  (['--', '---'] as const).flatMap((line) =>
    (['', ...COUNTS] as const)
      .filter((end) => start || end)
      .map((end): ErArrow => `${start}${line}${end}`),
  ),
);

/** 矢印の中に書ける、関係の種類。 */
export const KINDS = [...RELATIONS, ...UML] as const;

/** 多重度のない矢印。+-- は包含で、+ の側が親。ダッシュを 1 本足すと点線になる。-(o- は、要求（半円）と提供（丸）のインターフェースの接続。 */
// @trace SPEC-DSL-010
export const ARROWS = [
  ...RELATION_ARROWS,
  ...UML_ARROWS,
  '+--',
  '<-->',
  '<->',
  '-->',
  '<--',
  '---',
  '->',
  '<-',
  '--',
  '-(o-',
  '-o)-',
] as const;
export type Arrow = (typeof ARROWS)[number] | ErArrow;
const COUNT_PATTERN = COUNTS.map((c) => c.replace(/[.*]/g, '\\$&')).join('|');
/** 「a --1」は 1 という id への矢印なので、多重度の外側には空白が要る。 */
const ER_PATTERN = [
  `(?<=\\s)(?:${COUNT_PATTERN})-{2,3}(?:(?:${COUNT_PATTERN})(?=\\s))?`,
  `-{2,3}(?:${COUNT_PATTERN})(?=\\s)`,
];
/** 矢印に当てはまる、正規表現の一部。 */
export const ARROW_PATTERN = ARROWS.map((a): string => {
  // 「a <-inherit-b」は、inherit-b という id への矢印
  const rest = umlOf(a)?.isReversed ? '(?=\\s)' : '';
  return a.replace(/[()+]/g, '\\$&') + rest;
})
  .concat(ER_PATTERN)
  .join('|');

export interface DiagramNode {
  id: string;
  label: string;
  /** 入っているグループの id。どこにも入っていなければ null。 */
  parent: string | null;
  group: boolean;
  /** 書いていないときは undefined（図の形を変えない）。グループなら package だけ。 */
  shape?: Shape;
  /** 塗りの色。red などの名前か、小文字の #rrggbb。色を付けていなければ持たない。 */
  fill?: string;
  /** 図で折りたたんでいるか。開いていれば持たない。 */
  collapsed?: true;
  /** @like(id) と書いた見本の id。図に反映したら、テキストから消す。形とは一緒に書けない。 */
  like?: string;
  /** 要求の id は、矢印で使うノードの id とは別。 */
  requirement?: { id: string; text: string };
  /** クラスの行か、表の列。図に並ぶ順で、区切り線は DIVIDER。クラスと表なら、行がなくても空の配列を持つ。 */
  members?: string[];
}

export interface DiagramEdge {
  /** 両端の図形の id。つながっていない端は LOOSE。 */
  source: string;
  target: string;
  /** 表の列につながる端の、列の書き方（columnRefs の形）。表そのものにつながっていれば持たない。 */
  sourceColumn?: string;
  targetColumn?: string;
  label: string;
  arrow: Arrow;
  /** 矢印の両端に付けたラベル。なければ持たない。 */
  sourceLabel?: string;
  targetLabel?: string;
}

/** 矢印の端に付けるラベル。 */
export const END_LABELS = ['sourceLabel', 'targetLabel'] as const;
export type EndLabel = (typeof END_LABELS)[number];
/** 端のラベルが、どちらも同じか。 */
export const sameEnds = (a: DiagramEdge, b: DiagramEdge) =>
  END_LABELS.every((end) => (a[end] ?? '') === (b[end] ?? ''));

export const ENDS = ['source', 'target'] as const;
export type End = (typeof ENDS)[number];
export const COLUMN_OF = { source: 'sourceColumn', target: 'targetColumn' } as const;
/** 矢印の端の書き方。表の列なら「表.列」。 */
export function endText(edge: DiagramEdge, end: End): string {
  const column = edge[COLUMN_OF[end]];
  return column === undefined ? edge[end] : `${edge[end]}.${column}`;
}
/** 矢印を、ラベルを除いて示す。 */
export const arrowText = (edge: DiagramEdge) =>
  `${endText(edge, 'source')} ${edge.arrow} ${endText(edge, 'target')}`;

/** 表の行で、欄を分ける |。前後に空白のないものは、ただの文字とみなす。 */
// @trace SPEC-DSL-027
export const SEPARATOR = /(?<=^| )\|(?= |$)/;

/** 中に行を並べて書く形か。 */
export const hasRows = (shape?: Shape) => shape === 'class' || shape === 'table';

export const isJoint = ({ arrow }: { arrow: Arrow }) => arrow === '-(o-' || arrow === '-o)-';

/** 両端を入れ替えて書いたときの矢印。 */
export function flipArrow(arrow: Arrow): Arrow {
  const uml = umlOf(arrow);
  if (uml) return uml.isReversed ? `-${uml.kind}->` : `<-${uml.kind}-`;
  const er = erOf(arrow);
  if (er) return `${er.end}${er.line}${er.start}`;
  const mirror: Record<string, string> = { '<': '>', '>': '<', '(': ')', ')': '(' };
  const flipped = [...arrow].reverse().map((c) => mirror[c] ?? c);
  return flipped.join('') as Arrow;
}

/** UML の関係なら、その種類と、右から左へ書いた形か。 */
export function umlOf(arrow: Arrow): { kind: UmlKind; isReversed: boolean } | undefined {
  const kind = UML.find((k) => arrow === `-${k}->` || arrow === `<-${k}-`);
  return kind && { kind, isReversed: arrow.startsWith('<') };
}

/** 多重度の付いた矢印なら、両端の多重度と線。付いていない端は空文字。 */
export function erOf(
  arrow: Arrow,
): { start: Count | ''; line: '--' | '---'; end: Count | '' } | undefined {
  const [, start, line, end] = /^([^-<+]*)(--|---)([^->]*)$/.exec(arrow) ?? [];
  if (!start && !end) return undefined;
  return { start: start as Count | '', line: line as '--' | '---', end: end as Count | '' };
}

export const isRelation = (arrow: Arrow): arrow is Relation =>
  RELATION_ARROWS.some((a) => a === arrow);

/** 図に出るラベル。関係なら <<satisfy>> など。 */
export const drawnLabel = ({ arrow, label }: DiagramEdge) =>
  isRelation(arrow) ? `<<${arrow.slice(1, -2)}>>` : label;

/** 要求・提供の接続を、要求する側が先の書き方にそろえる。関係をラベルで書いた線は、関係の矢印にそろえる。 */
export function canonical(edge: DiagramEdge): DiagramEdge {
  if (edge.arrow === '-->') {
    const arrow = RELATION_ARROWS.find((a) => drawnLabel({ ...edge, arrow: a }) === edge.label);
    return arrow ? { ...edge, arrow, label: '' } : edge;
  }
  if (edge.arrow !== '-o)-') return edge;
  return { ...edge, source: edge.target, target: edge.source, arrow: '-(o-' };
}

/** つながっていない端。id に使えない文字なので、図形の id とは重ならない。 */
// @trace SPEC-DSL-021
export const LOOSE = '?';
export const isLoose = ({ source, target }: Pick<DiagramEdge, 'source' | 'target'>) =>
  source === LOOSE || target === LOOSE;

export interface Diagram {
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

const ID_PART = '[\\p{L}\\p{N}_]+';
/** id。途中のハイフンは使えるが、矢印と紛れるので末尾と連続は使えない。 */
// @trace SPEC-DSL-005
export const ID_PATTERN = `${ID_PART}(?:-${ID_PART})*`;
