import { type Diagram, type DiagramNode, LOOSE } from './model';
import { EDGE, EDGE_PARTS, GROUP, insideCards, LIKE, NODE, REF } from './parser';
import { splitText } from './sections';

/** テキストの中で id が書かれているところ。line と start は 0 から。 */
export interface Mention {
  id: string;
  line: number;
  start: number;
  /** 何番目のページか。id は、同じページの中だけで通じる。 */
  page: number;
  /** 図形かグループを定義している行か。そうでなければ、矢印かグループの中での参照。 */
  isDefinition: boolean;
}

export function mentions(text: string): Mention[] {
  return splitText(text).sections.flatMap(({ name, lines, start }, i) =>
    mentionsIn(lines, start, name === undefined ? 0 : i + 1),
  );
}

/** その位置（0 から）に id があれば、同じページで同じ id が書かれたところを、すべて返す。 */
// @trace SPEC-VSC-015
export function mentionsAt(text: string, line: number, column: number): Mention[] {
  const all = mentions(text);
  const here = all.find(
    (m) => m.line === line && m.start <= column && column <= m.start + m.id.length,
  );
  return all.filter((m) => m.page === here?.page && m.id === here.id);
}

function mentionsIn(lines: string[], first: number, page: number): Mention[] {
  const isInside = insideCards(lines);
  return lines.flatMap((raw, i) => {
    if (isInside[i]) return [];
    const line = first + i;
    const body = raw.trim();
    const indent = raw.length - raw.trimStart().length;
    const found = [GROUP, EDGE, NODE, REF].map((form) => form.exec(body)).find((m) => m !== null);
    if (!found) return [];
    // 矢印だけは id が 2 つある。行の全体が id なら、番号のない一致を使う
    const isEdge = EDGE.test(body) && !GROUP.test(body);
    const parts = isEdge ? [EDGE_PARTS.source, EDGE_PARTS.target] : [found.length > 1 ? 1 : 0];
    // つながっていない端は id ではないので、定義も参照もない
    const like = isEdge ? undefined : LIKE.exec(found[3] ?? '')?.[1];
    const sample = like && {
      id: like,
      line,
      start: indent + (found.indices?.[3]?.[0] ?? 0) + 'like('.length,
      page,
      isDefinition: false,
    };
    return parts
      .filter((part) => found[part] !== LOOSE)
      .map((part) => ({
        id: found[part] as string,
        line,
        start: indent + (found.indices?.[part]?.[0] ?? 0),
        page,
        isDefinition: !isEdge && found.length > 1,
      }))
      .concat(sample || []);
  });
}

/**
 * id だけを書き換えたノードを見つける（前の id → 新しい id）。
 *
 * 消えたノードと増えたノードのうち、ラベルと所属が同じものを、同じノードとみなす。ラベルがなければ、形も比べる。
 * 候補が複数あれば書いてある順に対応させ、数が合わなければ決められないので、別のものとする。
 * known は、すでに分かっている付け替え。
 */
// @trace SPEC-PAT-022
export function findRenames(
  before: Diagram,
  after: Diagram,
  known: ReadonlyMap<string, string> = new Map(),
): Map<string, string> {
  const renames = new Map(known);
  const taken = new Set(known.values());
  const ids = (d: Diagram) => new Set(d.nodes.map((n) => n.id));
  const [old, now] = [ids(before), ids(after)];
  let removed = before.nodes.filter((n) => !now.has(n.id) && !known.has(n.id));
  let added = after.nodes.filter((n) => !old.has(n.id) && !taken.has(n.id));
  const keyOf = ({ group, label, shape, parent }: DiagramNode, isOld: boolean) =>
    JSON.stringify([
      group,
      label || [shape],
      isOld ? (renames.get(parent ?? '') ?? parent) : parent,
    ]);
  // 親の対応が決まると、中身の対応も決まる
  for (let size = -1; size !== renames.size; ) {
    size = renames.size;
    for (const key of new Set(removed.map((n) => keyOf(n, true)))) {
      const from = removed.filter((n) => keyOf(n, true) === key);
      const to = added.filter((n) => keyOf(n, false) === key);
      if (from.length !== to.length) continue;
      from.forEach((n, i) => {
        renames.set(n.id, (to[i] as DiagramNode).id);
      });
    }
    const matched = new Set(renames.values());
    removed = removed.filter((n) => !renames.has(n.id));
    added = added.filter((n) => !matched.has(n.id));
  }
  return renames;
}

export function renameDiagram({ nodes, edges }: Diagram, ids: Map<string, string>): Diagram {
  const to = (id: string) => ids.get(id) ?? id;
  return {
    nodes: nodes.map((n) => ({
      ...n,
      id: to(n.id),
      parent: n.parent === null ? null : to(n.parent),
    })),
    edges: edges.map((e) => ({ ...e, source: to(e.source), target: to(e.target) })),
  };
}
