import { isElectrical, SETTING_KEYS } from './electrical';
import { iconName, iconOf } from './icons';
import {
  type Arrow,
  type CardShape,
  type Count,
  type ErArrow,
  erOf,
  type IconShape,
  isRelation,
  type Shape,
  type UmlArrow,
  type UmlKind,
  umlOf,
} from './model';

/** Draw.io のスタイル文字列（`ellipse;html=1;`）。値のない項目は undefined を持つ。 */
type Style = Map<string, string | undefined>;

function read(style: string): Style {
  const map: Style = new Map();
  for (const item of style.split(';')) {
    if (item.trim() === '') continue;
    const eq = item.indexOf('=');
    if (eq < 0) map.set(item.trim(), undefined);
    else map.set(item.slice(0, eq).trim(), item.slice(eq + 1));
  }
  return map;
}

function write(style: Style): string {
  return [...style].map(([k, v]) => (v === undefined ? `${k};` : `${k}=${v};`)).join('');
}

export function styleValue(style: string, key: string): string | undefined {
  return read(style).get(key);
}

export function hasFlag(style: string, flag: string): boolean {
  const map = read(style);
  return map.has(flag) && map.get(flag) === undefined;
}

/** 形ごとの、その形だけに関わるスタイル。 */
const SHAPE_STYLE: Record<Exclude<Shape, IconShape | CardShape>, string> = {
  rect: 'rounded=0;',
  rounded: 'rounded=1;',
  ellipse: 'ellipse;',
  diamond: 'rhombus;',
  hexagon: 'shape=hexagon;perimeter=hexagonPerimeter2;size=0.25;fixedSize=0;',
  cylinder: 'shape=cylinder3;boundedLbl=1;backgroundOutline=1;size=15;',
  cloud: 'ellipse;shape=cloud;',
  actor: 'shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top;',
  document: 'shape=document;boundedLbl=1;',
  note: 'shape=note;size=15;',
  text: 'text;strokeColor=none;fillColor=none;align=center;verticalAlign=middle;',
  start:
    'ellipse;shape=startState;fillColor=strokeColor;verticalLabelPosition=bottom;verticalAlign=top;',
  end: 'ellipse;shape=endState;fillColor=strokeColor;verticalLabelPosition=bottom;verticalAlign=top;',
  package: 'shape=folder;fontStyle=1;spacingTop=10;tabWidth=40;tabHeight=14;tabPosition=left;',
  component: 'shape=module;spacingLeft=20;align=center;verticalAlign=top;',
  subprocess: 'shape=process;backgroundOutline=1;',
  parallelogram: 'shape=parallelogram;perimeter=parallelogramPerimeter;shapeInside=1;fixedSize=1;',
  triangle: 'triangle;shapeInside=1;',
  manual_input: 'shape=manualInput;boundedLbl=1;',
  double_ellipse: 'ellipse;shape=doubleEllipse;',
  'dfd.store': 'shape=partialRectangle;left=0;right=0;',
  'dfd.open_store': 'shape=partialRectangle;right=0;',
  'dfd.store_id':
    'shape=mxgraph.dfd.dataStoreID;align=left;spacingLeft=3;points=[[0,0],[0.5,0],[1,0],[0,0.5],[1,0.5],[0,1],[0.5,1],[1,1]];',
  'dfd.external': 'shape=mxgraph.dfd.externalEntity;',
  'dfd.start': 'shape=mxgraph.dfd.start;',
  'dfd.archive': 'shape=mxgraph.dfd.archive;',
  'dfd.check': 'shape=mxgraph.dfd.check2;',
  'dfd.loop': 'shape=mxgraph.dfd.loop;',
};
const SHAPE_KEYS = [
  ...['ellipse', 'rhombus', 'text', 'shape', 'rounded', 'perimeter', 'size', 'fixedSize'],
  ...['boundedLbl', 'backgroundOutline', 'verticalLabelPosition'],
  ...['tabWidth', 'tabHeight', 'tabPosition'],
  ...['triangle', 'left', 'right', 'top', 'bottom'],
];
const BY_SHAPE_NAME: Record<string, Shape> = {
  ellipse: 'ellipse',
  rhombus: 'diamond',
  hexagon: 'hexagon',
  cylinder: 'cylinder',
  cylinder3: 'cylinder',
  datastore: 'cylinder',
  cloud: 'cloud',
  umlActor: 'actor',
  actor: 'actor',
  document: 'document',
  note: 'note',
  startState: 'start',
  endState: 'end',
  folder: 'package',
  module: 'component',
  component: 'component',
  process: 'subprocess',
  parallelogram: 'parallelogram',
  triangle: 'triangle',
  manualInput: 'manual_input',
  doubleEllipse: 'double_ellipse',
  'mxgraph.dfd.dataStoreID': 'dfd.store_id',
  'mxgraph.dfd.externalEntity': 'dfd.external',
  'mxgraph.dfd.start': 'dfd.start',
  'mxgraph.dfd.archive': 'dfd.archive',
  'mxgraph.dfd.check2': 'dfd.check',
  'mxgraph.dfd.loop': 'dfd.loop',
};

/** 辺の一部を描かない四角のうち、データストアの形。表のセルなど、ほかの描き方なら undefined。 */
function storeOf(style: Style): Shape | undefined {
  const isDrawn = (side: string) => (style.get(side) ?? '1') !== '0';
  if (!isDrawn('top') || !isDrawn('bottom') || isDrawn('right')) return undefined;
  if (style.get('strokeColor') === 'none') return undefined;
  return isDrawn('left') ? 'dfd.open_store' : 'dfd.store';
}

/** 開始点と終了点。大きさは決まっていて、塗りも形の一部。 */
export const isDot = (shape: Shape | undefined) => shape === 'start' || shape === 'end';

/** 開始点と終了点の塗りと線の色のうち、人が選んだのではないもの。 */
function dropDotColors(map: Style): void {
  const fill = map.get('fillColor');
  if (fill !== 'strokeColor' && fill !== '#000000') return;
  map.delete('fillColor');
  // パレットの開始点と終了点は、黒の塗りに赤の線
  if (map.get('strokeColor') === '#ff0000') map.delete('strokeColor');
}

/** スタイルから形を読む。ふつうの四角と、知らない形は undefined。 */
// @trace SPEC-PAT-019 SPEC-EXT-018
export function shapeOf(style: string): Shape | undefined {
  const map = read(style);
  const icon = iconName((key) => map.get(key));
  if (icon) return icon;
  const name = map.get('shape');
  // パレットの「Component」の右上に付く小さな印は、コンポーネントそのものではない
  if (map.has('jettyWidth') && BY_SHAPE_NAME[name ?? ''] === 'component') return undefined;
  if (name === 'partialRectangle') return storeOf(map);
  if (name !== undefined) return BY_SHAPE_NAME[name];
  if (map.has('ellipse')) return map.get('fillColor') === 'strokeColor' ? 'start' : 'ellipse';
  if (map.has('rhombus')) return 'diamond';
  if (map.has('triangle')) return 'triangle';
  if (map.has('text')) return 'text';
  return map.get('rounded') === '1' ? 'rounded' : undefined;
}

// @trace SPEC-PAT-004 SPEC-PAT-020 SPEC-PAT-037
export function withShape(style: string, shape: Shape): string {
  const map = read(style);
  const current = shapeOf(style);
  const before = iconOf(current);
  const icon = iconOf(shape);
  if (before) {
    // 色や文字の位置もアイコンの一部なので、次の形に持ち越さない
    for (const key of read(before.style).keys()) if (key !== 'html') map.delete(key);
    if (!icon) map.set('whiteSpace', 'wrap');
    if (isElectrical(current)) for (const key of SETTING_KEYS) map.delete(key);
  }
  if (icon) map.delete('whiteSpace');
  if (current === 'text') {
    // 「text」の枠なし・塗りなしは形の一部なので、次の形に持ち越さない
    for (const key of ['strokeColor', 'fillColor']) if (map.get(key) === 'none') map.delete(key);
  }
  if (isDot(current) && !isDot(shape)) dropDotColors(map);
  // 三角形と電気記号の向き。ほかの形では、形が横倒しになる
  const isTurned = current === 'triangle' ? shape !== 'triangle' : isElectrical(current);
  if (isTurned && !isElectrical(shape)) map.delete('direction');
  if (current && !before) {
    // 文字の位置なども、前の形が決めたままなら持ち越さない
    const own = read(SHAPE_STYLE[current as keyof typeof SHAPE_STYLE]);
    for (const [k, v] of own) if (!COLORS.includes(k) && map.get(k) === v) map.delete(k);
  }
  for (const key of SHAPE_KEYS) map.delete(key);
  const next = read(icon ? icon.style : SHAPE_STYLE[shape as keyof typeof SHAPE_STYLE]);
  const isWhole = icon !== undefined || shape === 'text';
  for (const [k, v] of map) if (!next.has(k) || !isWhole) next.set(k, v);
  return write(next);
}

/** 線の端。始点の側か、終点の側か。 */
export type Side = 'start' | 'end';

/** 線の端の形（classic・oval など）。何も付いていなければ none。 */
export function headOf(style: string, side: Side): string {
  return read(style).get(`${side}Arrow`) ?? (side === 'end' ? 'classic' : 'none');
}

/** 2 本の線の、端の形と大きさだけを入れ替える。 */
export function swapHeads(a: [string, Side], b: [string, Side]): [string, string] {
  const [from, to] = [read(a[0]), read(b[0])];
  for (const part of ['Arrow', 'Fill', 'Size']) {
    const [keyA, keyB] = [a[1] + part, b[1] + part];
    const [x, y] = [from.get(keyA), to.get(keyB)];
    if (y === undefined) from.delete(keyA);
    else from.set(keyA, y);
    if (x === undefined) to.delete(keyB);
    else to.set(keyB, x);
  }
  return [write(from), write(to)];
}

export function withStyles(style: string, values: Record<string, string>): string {
  const map = read(style);
  for (const [key, value] of Object.entries(values)) map.set(key, value);
  return write(map);
}

/** 指定を取り除く。ほかの指定は変えない。 */
export function withoutStyles(style: string, keys: string[]): string {
  const map = read(style);
  if (!keys.some((key) => map.has(key))) return style;
  for (const key of keys) map.delete(key);
  return write(map);
}

/** 包含の、親の側に付く ⊕。 */
const CONTAINMENT = 'sysMLPackCont';

/** 線に描く矢印。関係なら点線の矢印で、種類はラベルが表す。 */
export const lineOf = (arrow: Arrow): Arrow => (isRelation(arrow) ? '-->' : arrow);

/** UML の関係の矢じり。side は、左から右へ書いたときに付く側。大きさは Draw.io のパレットと同じ。 */
const UML_HEADS: Record<UmlKind, { side: Side; head: string; fill: string; size: string }> = {
  inherit: { side: 'end', head: 'block', fill: '0', size: '16' },
  realize: { side: 'end', head: 'block', fill: '0', size: '12' },
  aggregate: { side: 'start', head: 'diamondThin', fill: '0', size: '24' },
  compose: { side: 'start', head: 'diamondThin', fill: '1', size: '24' },
};
const opposite = (side: Side): Side => (side === 'end' ? 'start' : 'end');
/** ひし形の反対側にあってもよい、ふつうの矢じり。 */
const PLAIN_HEADS = ['none', 'open', 'openThin', 'classic', 'classicThin'];

// @trace SPEC-EXT-013
function umlArrowOf(style: string): UmlArrow | undefined {
  const map = read(style);
  const isDashed = map.get('dashed') === '1';
  for (const side of ['start', 'end'] as const) {
    const [head, other] = [headOf(style, side), headOf(style, opposite(side))];
    const isFilled = map.get(`${side}Fill`) !== '0';
    let kind: UmlKind | undefined;
    if (/^block(Thin)?$/.test(head) && !isFilled && other === 'none') {
      kind = isDashed ? 'realize' : 'inherit';
    } else if (/^diamond(Thin)?$/.test(head) && !isDashed && PLAIN_HEADS.includes(other)) {
      kind = isFilled ? 'compose' : 'aggregate';
    }
    if (kind) return UML_HEADS[kind].side === side ? `-${kind}->` : `<-${kind}-`;
  }
  return undefined;
}

/** 両端の形をなくしたスタイル。 */
function withoutHeads(style: string): string {
  const map = read(style);
  for (const side of ['start', 'end']) {
    for (const part of ['Arrow', 'Fill', 'Size']) map.delete(side + part);
  }
  return write(map);
}

// @trace SPEC-PAT-031
function withUml(style: string, arrow: UmlArrow): string {
  const { kind, isReversed } = umlOf(arrow) as { kind: UmlKind; isReversed: boolean };
  const { side: usual, head, fill, size } = UML_HEADS[kind];
  const side = isReversed ? opposite(usual) : usual;
  const change = (from: string) => {
    const map = read(from);
    map.set(`${side}Fill`, fill);
    if (kind === 'realize') map.set('dashed', '1');
    else map.delete('dashed');
    return map;
  };
  // 三角どうし、ひし形どうしなら、大きさと反対側の形も残す
  const near = write(change(style));
  if (umlArrowOf(near) === arrow) return near;
  const map = change(withoutHeads(style));
  map
    .set(`${side}Arrow`, head)
    .set(`${side}Size`, size)
    .set(`${opposite(side)}Arrow`, 'none');
  return write(map);
}

/** 多重度を表す端の形。大きさは Draw.io のパレットと同じく、指定しない。 */
const ER_HEADS: Record<Count | '', string> = {
  '': 'none',
  '1': 'ERone',
  '1..1': 'ERmandOne',
  '0..1': 'ERzeroToOne',
  '*': 'ERmany',
  '0..*': 'ERzeroToMany',
  '1..*': 'ERoneToMany',
};
const COUNT_OF = new Map(
  Object.entries(ER_HEADS).map(([count, head]) => [head, count as Count | '']),
);

/** 両端が、多重度か何もなしの線なら、その矢印。 */
// @trace SPEC-EXT-015
function erArrowOf(style: string): ErArrow | undefined {
  const [start, end] = [COUNT_OF.get(headOf(style, 'start')), COUNT_OF.get(headOf(style, 'end'))];
  if (start === undefined || end === undefined || !(start || end)) return undefined;
  return `${start}${styleValue(style, 'dashed') === '1' ? '---' : '--'}${end}`;
}

// @trace SPEC-PAT-033
function withEr(style: string, arrow: ErArrow): string {
  const { start, line, end } = erOf(arrow) as NonNullable<ReturnType<typeof erOf>>;
  const map = read(erArrowOf(style) ? style : withoutHeads(style));
  map.set('startArrow', ER_HEADS[start]).set('endArrow', ER_HEADS[end]);
  if (line === '---') map.set('dashed', '1');
  else map.delete('dashed');
  return write(map);
}

/** 両端の形が、UML の関係や多重度を表すか。 */
const hasMeaning = (style: string) => Boolean(umlArrowOf(style) ?? erArrowOf(style));

export function arrowOf(style: string): Arrow {
  const known = umlArrowOf(style) ?? erArrowOf(style);
  if (known) return known;
  const map = read(style);
  const start = (map.get('startArrow') ?? 'none') !== 'none';
  const end = (map.get('endArrow') ?? 'classic') !== 'none';
  const dashed = map.get('dashed') === '1';
  if (map.get('startArrow') === CONTAINMENT && !end && !dashed) return '+--';
  const line = dashed ? '--' : '-';
  if (!start && !end) return dashed ? '---' : '--';
  return `${start ? '<' : ''}${line}${end ? '>' : ''}` as Arrow;
}

// @trace SPEC-PAT-004 SPEC-PAT-027
export function withArrow(style: string, written: Arrow): string {
  if (umlOf(written)) return withUml(style, written as UmlArrow);
  if (erOf(written)) return withEr(style, written as ErArrow);
  const changed = withPlainArrow(hasMeaning(style) ? withoutHeads(style) : style, written);
  // 残した片側の形が、UML の関係や多重度に見えてしまうとき
  return hasMeaning(changed) ? withPlainArrow(withoutHeads(style), written) : changed;
}

function withPlainArrow(style: string, written: Arrow): string {
  const arrow = lineOf(written);
  const map = read(style);
  if (arrow === '+--') {
    for (const key of ['dashed', 'startFill', 'endFill', 'endSize']) map.delete(key);
    map.set('startArrow', CONTAINMENT).set('startSize', '12').set('endArrow', 'none');
    return write(map);
  }
  if (map.get('startArrow') === CONTAINMENT) {
    map.delete('startArrow');
    map.delete('startSize');
  }
  if (isRelation(written) && ['none', 'classic'].includes(map.get('endArrow') ?? 'classic')) {
    map.set('endArrow', 'open').set('endSize', '12');
  }
  const set = (key: string, on: boolean, fallback: string | undefined) => {
    if (!on) map.set(key, 'none');
    else if ((map.get(key) ?? fallback ?? 'none') === 'none') map.set(key, 'classic');
  };
  const dashed = arrow === '---' || (arrow.includes('--') && arrow !== '--');
  if (map.has('startArrow') || arrow.startsWith('<')) {
    set('startArrow', arrow.startsWith('<'), undefined);
  }
  if (map.has('endArrow') || !arrow.endsWith('>')) {
    set('endArrow', arrow.endsWith('>'), 'classic');
  }
  if (dashed) map.set('dashed', '1');
  else map.delete('dashed');
  return write(map);
}

const COLORS = ['fillColor', 'strokeColor', 'fontColor'];

/** 形を変えても残す色。 */
export function colorsOf(style: string): Record<string, string> {
  const map = read(style);
  if (isDot(shapeOf(style))) dropDotColors(map);
  return Object.fromEntries(
    COLORS.flatMap((key) => {
      const value = map.get(key);
      return value === undefined ? [] : [[key, value]];
    }),
  );
}

export const DEFAULT_GROUP_STYLE = 'swimlane;whiteSpace=wrap;html=1;startSize=30;rounded=1;';

/** 名前をタブに出し、中に図形を入れられるパッケージ。Draw.io の UML 2.5 のパレットと同じ。 */
const PACKAGE_GROUP: Record<string, string> = {
  shape: 'folder',
  fontStyle: '1',
  tabWidth: '110',
  tabHeight: '30',
  tabPosition: 'left',
  html: '1',
  boundedLbl: '1',
  labelInHeader: '1',
  container: '1',
  collapsible: '0',
  recursiveResize: '0',
  whiteSpace: 'wrap',
};

export const isPackage = (style: string) => shapeOf(style) === 'package';
/** パッケージの名前を、タブの中に出しているか。 */
export const isTabNamed = (style: string) =>
  isPackage(style) &&
  styleValue(style, 'labelInHeader') === '1' &&
  styleValue(style, 'boundedLbl') === '1';

/** 図形やグループを、中に図形を入れられるパッケージにする。色などは残す。 */
// @trace SPEC-PAT-043
export function asPackageGroup(style: string): string {
  if (isTabNamed(style)) return withStyles(style, { container: '1', collapsible: '0' });
  const plain = isPackage(style) ? style : withShape(style, 'package');
  // 見出しや文字の位置は、タブの中に合わない
  const rest = withoutStyles(plain, [
    ...['swimlane', 'startSize', 'horizontal', 'spacingTop', 'spacingLeft'],
    ...['align', 'verticalAlign', 'verticalLabelPosition', 'labelPosition'],
  ]);
  return withStyles(rest, PACKAGE_GROUP);
}

export function newNodeStyle(shape: Shape | undefined): string {
  return withShape('whiteSpace=wrap;html=1;', shape ?? 'rect');
}

export function newEdgeStyle(arrow: Arrow): string {
  return withArrow('edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;', arrow);
}
