import { isBadge, isBlankBadge } from './badge';
import { fillOf } from './color';
import { columnRefs } from './columns';
import { type Cell, DrawioFile } from './drawio';
import { hasText, labelsOf } from './ends';
import { format } from './formatter';
import { findJoints, Joint } from './joint';
import { labelToText } from './label';
import { endIdOf } from './loose';
import {
  COLUMN_OF,
  canonical,
  type Diagram,
  type DiagramEdge,
  type DiagramNode,
  END_LABELS,
  ENDS,
  ID_PATTERN,
  LOOSE,
} from './model';
import { arrowOf, hasFlag, shapeOf, styleValue } from './style';

import { type Card, partsOf, readCards } from './sysml';
import { rowIndex } from './tables';

export interface ExtractResult {
  text: string;
  /** id を付け替えた後の図。付け替えがなければ、元の文字列のまま。 */
  xml: string;
  /** テキストに出さなかった図形と線の数。 */
  hidden: number;
}

/** 図から読んだ構造と、矢印ごとの元の線か接続（edges と同じ順）。 */
export interface Reading {
  diagram: Diagram;
  cards: Map<string, Card>;
  wires: (Cell | Joint)[];
  hidden: number;
}

export function extract(source: string): ExtractResult {
  const file = DrawioFile.parse(source);
  const renamed = friendlyIds(file, readDiagram(file).diagram.nodes);
  if (renamed.size > 0) file.rename(renamed);
  const { diagram, hidden } = readDiagram(file);
  const xml = renamed.size > 0 ? file.serialize() : source;
  return { text: format(diagram), xml, hidden };
}

/** keep にある id は、表の空のセルなどでも残す。balls にある丸は、1 行にまとめず図形として読む。 */
// @trace SPEC-EXT-003 SPEC-EXT-004 SPEC-EXT-010 SPEC-EXT-012 SPEC-EXT-016 SPEC-EXT-020
export function readDiagram(
  file: DrawioFile,
  keep: Iterable<string> = [],
  balls: Set<string> = new Set(),
  expanded: Set<string> = new Set(),
): Reading {
  const joints = findJoints(file).filter((j) => !balls.has(j.id));
  const jointOf = new Map(joints.flatMap((j) => j.cells.map((c) => [c, j] as const)));
  const all = [...file.cells.values()];
  const joined = new Set(joints.flatMap((j) => [j.source, j.target]));
  const cards = readCards(file, expanded, joined);
  const owners = partsOf(cards);
  // 表の列につながる線は、表につながる矢印として読み、列の名前を添える
  const endOf = (c: Cell, end: 'source' | 'target') => {
    const id = endIdOf(file, c, end);
    return owners.get(id) ?? id;
  };
  const vertices = all.filter(
    (c) => c.isVertex && !file.isOnEdge(c) && !jointOf.has(c) && !owners.has(c.id),
  );
  const isVertex = new Set(vertices.map((c) => c.id));
  // ほかの線につながる線は、テキストで表せない
  const isEnd = (id: string) => id === LOOSE || isVertex.has(id);
  const isWire = (c: Cell) => c.isEdge && isEnd(endOf(c, 'source')) && isEnd(endOf(c, 'target'));
  const wires = [...new Set(all.flatMap((c) => jointOf.get(c) ?? (isWire(c) ? c : [])))];
  let hiddenLabels = 0;
  const edges = wires.map((w): DiagramEdge => {
    if (w instanceof Joint) {
      const labels = w.cells.flatMap((c) => file.children(c.id)).filter(hasText);
      hiddenLabels += labels.filter((c) => c !== w.labelCell).length;
      return w.edge;
    }
    const labels = labelsOf(file, w);
    hiddenLabels += labels.hidden;
    const [source, target] = [endOf(w, 'source'), endOf(w, 'target')];
    const edge: DiagramEdge = {
      source,
      target,
      label: textOf(labels.center),
      arrow: arrowOf(w.style),
    };
    for (const end of ENDS) {
      const { rows, members } = cards.get(edge[end]) ?? {};
      const at = rows ? rowIndex(file, rows, endIdOf(file, w, end)) : -1;
      const column = columnRefs(members ?? [])[at];
      if (column !== undefined) edge[COLUMN_OF[end]] = column;
    }
    for (const end of END_LABELS) {
      const cell = labels[end];
      if (cell) edge[end] = textOf(cell);
    }
    return canonical(edge);
  });

  // 表やクラスの空の部品は、矢印がつながるか、中に残すものがあるときだけ残す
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
  for (const c of vertices) {
    if ((textOf(c) !== '' || !isPiece(file, c)) && !isBadge(file, c)) show(c.id);
  }
  for (const e of edges) {
    show(e.source);
    show(e.target);
  }

  const nodes = vertices
    .filter((c) => shown.has(c.id))
    .map((c): DiagramNode => {
      const parent = c.ref('parent');
      const card = cards.get(c.id);
      if (card) {
        const node: DiagramNode = {
          id: c.id,
          label: textOf(card.name),
          group: false,
          shape: card.shape,
          parent: parent && isVertex.has(parent) ? parent : null,
        };
        if (card.requirement) node.requirement = card.requirement;
        if (card.members) node.members = card.members;
        setFill(node, c);
        if (c.isCollapsed) node.collapsed = true;
        return node;
      }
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
      const shape = shapeOf(c.style);
      // @trace SPEC-EXT-019
      if (shape && (!group || shape === 'package')) node.shape = shape;
      setFill(node, c);
      // @trace SPEC-EXT-021
      if (c.isCollapsed) node.collapsed = true;
      return node;
    });
  // 接続 1 つは、線 2 本でできている
  const edgeCount = all.filter((c) => c.isEdge).length - joints.length;
  const blanks = vertices.filter((c) => !shown.has(c.id) && isBlankBadge(file, c)).length;
  const hidden = vertices.length - nodes.length - blanks + edgeCount - edges.length + hiddenLabels;
  return { diagram: { nodes, edges }, wires, hidden, cards };
}

function setFill(node: DiagramNode, cell: Cell): void {
  const fill = fillOf(cell.style);
  if (fill) node.fill = fill;
}

/** 親が並べている部品か。表のセル、クラスの区切り線など。 */
function isPiece(file: DrawioFile, cell: Cell): boolean {
  const parent = file.cells.get(cell.ref('parent') ?? '');
  if (!parent?.isVertex) return false;
  return (
    styleValue(parent.style, 'childLayout') !== undefined ||
    styleValue(parent.style, 'shape') === 'tableRow'
  );
}

function textOf(cell: Cell): string {
  return labelToText(cell.label, cell.isHtml);
}

const VALID_ID = new RegExp(`^${ID_PATTERN}$`, 'u');
/** Draw.io が付ける id。20 文字の乱数 + 連番か、連番だけ。 */
const GENERATED_ID = /^([\w-]{20}-\d+|\d+)$/;

/** 読みにくい id の付け替え先を決める。reserved は、ほかで使われている id。 */
// @trace SPEC-EXT-005
export function friendlyIds(
  file: DrawioFile,
  nodes: DiagramNode[],
  reserved: Iterable<string> = [],
): Map<string, string> {
  const renamed = new Map<string, string>();
  const used = new Set([...file.cells.keys(), ...reserved]);
  for (const { id, label, shape } of nodes) {
    if (VALID_ID.test(id) && !GENERATED_ID.test(id)) continue;
    const base = slug(label, shape);
    let next = base;
    for (let n = 2; used.has(next); n++) next = `${base}_${n}`;
    used.add(next);
    renamed.set(id, next);
  }
  return renamed;
}

/** ラベルから id を作る。使える文字がなければ、形の名前にする。 */
function slug(label: string, shape = 'node'): string {
  const words = label
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '_')
    .replace(/^_+|_+$/g, '');
  const short = [...words].slice(0, 24).join('').replace(/_+$/, '');
  if (short === '') return shape.slice(shape.lastIndexOf('.') + 1);
  return /^\d+$/.test(short) ? `node_${short}` : short;
}
