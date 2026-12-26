import { columnName, columnRefs, readRef } from './columns';
import { tidy } from './label';
import { COLUMN_OF, type Diagram, type DiagramNode, ENDS, LOOSE } from './model';
import {
  EDGE,
  EDGE_PARTS,
  GROUP,
  insideCards,
  LIKE,
  NODE,
  parse,
  REF,
  unescapeLabel,
} from './parser';
import { bodyOf, splitText } from './sections';
import { splitColumn } from './tables';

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

/** 表の列が書かれているところ。id は、書いてある列の名前（引用符と # は含まない）。 */
interface ColumnMention extends Mention {
  table: string;
  /** 何番目の列か。 */
  column: number;
  /** 矢印の端なら、引用符と # も含めた書き方と、その場所。 */
  written?: { text: string; start: number };
}

export function mentions(text: string): Mention[] {
  return splitText(text).sections.flatMap(({ name, lines, start }, i) =>
    mentionsIn(lines, start, name === undefined ? 0 : i + 1),
  );
}

/** 表の列の行と、矢印の端に書いた列。 */
function columnMentions(text: string): ColumnMention[] {
  return splitText(text).sections.flatMap((section, i): ColumnMention[] => {
    const { lines, start: first, name } = section;
    const page = name === undefined ? 0 : i + 1;
    const { diagram, places } = parse(bodyOf(section));
    const tables = new Map(diagram.nodes.flatMap((n) => (n.shape === 'table' ? [[n.id, n]] : [])));
    return places.flatMap((place): ColumnMention[] => {
      const raw = lines[place.line] ?? '';
      const indent = raw.length - raw.trimStart().length;
      if (place.edge !== undefined) {
        const found = EDGE.exec(raw.trim());
        const edge = diagram.edges[place.edge];
        return ENDS.flatMap((end): ColumnMention[] => {
          const part = EDGE_PARTS[COLUMN_OF[end]];
          const [written, span] = [found?.[part], found?.indices?.[part]];
          const table = tables.get(edge?.[end] ?? '');
          const column = columnRefs(table?.members ?? []).indexOf(edge?.[COLUMN_OF[end]] ?? '');
          if (!written || !span || !table || column < 0) return [];
          const start = indent + span[0];
          const quoted = /^"(.*)"/.exec(written)?.[1];
          return [
            {
              id: quoted ?? written.replace(/#.*$/, ''),
              line: first + place.line,
              start: start + (quoted === undefined ? 0 : 1),
              page,
              isDefinition: false,
              table: table.id,
              column,
              written: { text: written, start },
            },
          ];
        });
      }
      const table = place.isDefinition ? tables.get(place.id ?? '') : undefined;
      if (!table) return [];
      let column = 0;
      return lines.slice(place.line + 1, place.lastLine).flatMap((row, k): ColumnMention[] => {
        const body = row.trim();
        if (body.startsWith('#') || tidy(unescapeLabel(body)) === '') return [];
        const typed = splitColumn(body).name || '_';
        return [
          {
            id: columnName(body),
            line: first + place.line + 1 + k,
            start: row.trimEnd().length - typed.length,
            page,
            isDefinition: true,
            table: table.id,
            column: column++,
          },
        ];
      });
    });
  });
}

const covers = (m: Mention, line: number, column: number) =>
  m.line === line && m.start <= column && column <= m.start + m.id.length;

/** その位置（0 から）にある id か、表の列。 */
export const mentionAt = (text: string, line: number, column: number): Mention | undefined =>
  [...mentions(text), ...columnMentions(text)].find((m) => covers(m, line, column));

/** 書き換えるところ。line・start・end は 0 から。 */
export interface TextEdit {
  line: number;
  start: number;
  end: number;
  text: string;
}

/**
 * その位置にある表の列の名前を変える。列の行と、その列を書いた矢印を書き換える。
 * 同じ名前の列の順（#2）が変わる矢印も直す。列でなければ undefined、使えない名前なら空。
 */
// @trace SPEC-VSC-030
export function renameColumn(
  text: string,
  line: number,
  column: number,
  name: string,
): TextEdit[] | undefined {
  const all = columnMentions(text);
  const here = all.find((m) => covers(m, line, column));
  if (!here) return undefined;
  const inTable = all.filter((m) => m.page === here.page && m.table === here.table);
  const row = inTable.find((m) => m.isDefinition && m.column === here.column);
  if (!row) return [];
  const lines = text.split(/\r?\n/);
  const bodies = inTable.filter((m) => m.isDefinition).map((m) => (lines[m.line] ?? '').trim());
  const old = lines[row.line] ?? '';
  const next = old.slice(0, row.start) + name.trim() + old.slice(row.start + row.id.length);
  // 印やコメント、閉じかっこと紛れる名前は、列として読めなくなる
  const [before, after] = [splitColumn(old.trim()), splitColumn(next.trim())];
  const isRead = before.mark === after.mark && columnName(next.trim()) === name.trim();
  if (!isRead || /[\r\n\\]/.test(name) || /^(#|===)|^(\}|-{2,})$/.test(next.trim())) return [];
  bodies[here.column] = next.trim();
  const refs = columnRefs(bodies.map((b) => tidy(unescapeLabel(b))));
  return [
    { line: row.line, start: row.start, end: row.start + row.id.length, text: name.trim() },
    ...inTable.flatMap(({ written, column: at, line }): TextEdit[] => {
      const ref = refs[at];
      if (!written || ref === undefined) return [];
      const [was, is] = [readRef(written.text), readRef(ref)];
      if (was.name === is.name && was.n === is.n) return [];
      const { start, text } = written;
      return [{ line, start, end: start + text.length, text: ref }];
    }),
  ];
}

/** その位置（0 から）に id か表の列があれば、同じページで同じものが書かれたところを、すべて返す。 */
// @trace SPEC-VSC-015 SPEC-VSC-030
export function mentionsAt(text: string, line: number, column: number): Mention[] {
  const all = mentions(text);
  const here = all.find((m) => covers(m, line, column));
  if (here) return all.filter((m) => m.page === here.page && m.id === here.id);
  const columns = columnMentions(text);
  const at = columns.find((m) => covers(m, line, column));
  return columns.filter(
    (m) => m.page === at?.page && m.table === at.table && m.column === at.column,
  );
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
    // 矢印だけは id が 2 つある。列は columnMentions で読む。行の全体が id なら、番号のない一致を使う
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
