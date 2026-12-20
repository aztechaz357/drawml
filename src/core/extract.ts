import { type Cell, DrawioFile } from './drawio';
import { format } from './formatter';
import { labelToText } from './label';
import { type Diagram, type DiagramEdge, type DiagramNode, ID_PATTERN } from './model';
import { arrowOf, hasFlag, shapeOf, styleValue } from './style';

export interface ExtractResult {
  text: string;
  /** id を付け替えた後の図。付け替えがなければ、元の文字列のまま。 */
  xml: string;
  /** テキストに出さなかった図形と線の数。 */
  hidden: number;
  pages: number;
}

/** 図から読んだ構造と、矢印ごとの元の線（edges と同じ順）。 */
export interface Reading {
  diagram: Diagram;
  edgeCells: Cell[];
  hidden: number;
}

export function extract(source: string): ExtractResult {
  const file = DrawioFile.parse(source);
  const renamed = friendlyIds(file, readDiagram(file).diagram.nodes);
  if (renamed.size > 0) file.rename(renamed);
  const { diagram, hidden } = readDiagram(file);
  const xml = renamed.size > 0 ? file.serialize() : source;
  return { text: format(diagram), xml, hidden, pages: file.pages };
}

/** 線のラベルを持つもの。線そのものか、線の上に 1 つだけ置いたラベル。 */
export function edgeLabelCell(file: DrawioFile, edge: Cell): Cell {
  if (edge.label !== '') return edge;
  const labels = file.children(edge.id).filter((c) => c.isVertex && c.label !== '');
  return labels.length === 1 ? (labels[0] as Cell) : edge;
}

/** keep にある id は、ラベルも矢印もなくても残す。 */
export function readDiagram(file: DrawioFile, keep: Iterable<string> = []): Reading {
  const all = [...file.cells.values()];
  const isOnEdge = (cell: Cell): boolean => {
    const parent = file.cells.get(cell.ref('parent') ?? '');
    return parent !== undefined && (parent.isEdge || (parent.isVertex && isOnEdge(parent)));
  };
  const vertices = all.filter((c) => c.isVertex && !isOnEdge(c));
  const isVertex = new Set(vertices.map((c) => c.id));
  const edgeCells = all.filter(
    (c) => c.isEdge && isVertex.has(c.ref('source') ?? '') && isVertex.has(c.ref('target') ?? ''),
  );

  // ラベルがあるか、矢印がつながるものと、それらを入れているグループだけを残す
  const shown = new Set<string>();
  const groups = new Set<string>();
  const show = (id: string | null) => {
    if (id === null || !isVertex.has(id)) return;
    if (shown.has(id)) return;
    shown.add(id);
    const parent = file.cells.get(id)?.ref('parent') ?? null;
    if (parent !== null && isVertex.has(parent)) groups.add(parent);
    show(parent);
  };
  for (const id of keep) show(id);
  for (const c of vertices) if (textOf(c) !== '') show(c.id);
  for (const e of edgeCells) {
    show(e.ref('source'));
    show(e.ref('target'));
  }

  const nodes = vertices
    .filter((c) => shown.has(c.id))
    .map((c): DiagramNode => {
      const parent = c.ref('parent');
      const group =
        groups.has(c.id) ||
        hasFlag(c.style, 'swimlane') ||
        styleValue(c.style, 'container') === '1';
      const node: DiagramNode = {
        id: c.id,
        label: textOf(c),
        parent: parent !== null && isVertex.has(parent) ? parent : null,
        group,
      };
      const shape = group ? undefined : shapeOf(c.style);
      if (shape) node.shape = shape;
      return node;
    });
  const edges = edgeCells.map(
    (c): DiagramEdge => ({
      source: c.ref('source') as string,
      target: c.ref('target') as string,
      label: textOf(edgeLabelCell(file, c)),
      arrow: arrowOf(c.style),
    }),
  );
  const edgeCount = all.filter((c) => c.isEdge).length;
  const hidden = vertices.length - nodes.length + edgeCount - edges.length;
  return { diagram: { nodes, edges }, edgeCells, hidden };
}

function textOf(cell: Cell): string {
  return labelToText(cell.label, cell.isHtml);
}

const VALID_ID = new RegExp(`^${ID_PATTERN}$`, 'u');
/** Draw.io が付ける id。20 文字の乱数 + 連番か、連番だけ。 */
const GENERATED_ID = /^([\w-]{20}-\d+|\d+)$/;

/** 読みにくい id の付け替え先を決める。reserved は、ほかで使われている id。 */
export function friendlyIds(
  file: DrawioFile,
  nodes: DiagramNode[],
  reserved: Iterable<string> = [],
): Map<string, string> {
  const renamed = new Map<string, string>();
  const used = new Set([...file.cells.keys(), ...reserved]);
  for (const { id, label } of nodes) {
    if (VALID_ID.test(id) && !GENERATED_ID.test(id)) continue;
    const base = slug(label);
    let next = base;
    for (let n = 2; used.has(next); n++) next = `${base}_${n}`;
    used.add(next);
    renamed.set(id, next);
  }
  return renamed;
}

function slug(label: string): string {
  const words = label
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '_')
    .replace(/^_+|_+$/g, '');
  const short = [...words].slice(0, 24).join('').replace(/_+$/, '');
  return short === '' || /^\d+$/.test(short) ? `node${short && `_${short}`}` : short;
}
