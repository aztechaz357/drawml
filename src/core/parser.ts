import { COLOR_NAMES, closestColor, isPaintable, nearFill, readColor } from './color';
import { columnName, columnRefs, findColumn, readRef, unquote } from './columns';
import {
  closestCount,
  closestName,
  closestRelation,
  closestShape,
  isNearCollapsed,
  resolveShape,
} from './icons';
import { tidy } from './label';
import { t } from './messages';
import {
  ARROW_PATTERN,
  type Arrow,
  COLLAPSED,
  COLUMN_OF,
  COUNTS,
  DIVIDER,
  type Diagram,
  type DiagramEdge,
  type DiagramNode,
  END_LABELS,
  ENDS,
  type End,
  FILL,
  hasRows,
  ID_PATTERN,
  isJoint,
  isRelation,
  KINDS,
  LOOSE,
} from './model';

import { isCard } from './sysml';
import { tidyColumn } from './tables';

/** 書き間違い。line は 1 から、start / end は 0 からの桁。 */
export interface ParseError {
  line: number;
  start: number;
  end: number;
  message: string;
  /** start から end までをこれに置き換えると直る。近い候補があるときだけ。 */
  fix?: string;
}

/** 図形か矢印が書いてあるところ。行は 0 から。 */
export interface Place {
  line: number;
  /** 要求・クラス・表なら、閉じる行。 */
  lastLine: number;
  /** 図形なら、その id。 */
  id?: string;
  /** 矢印なら、diagram.edges の何番目か。 */
  edge?: number;
  /** 定義か矢印の行か。そうでなければ、グループの中の id だけの行か、グループを閉じる行。 */
  isDefinition: boolean;
}

export interface ParseResult {
  diagram: Diagram;
  errors: ParseError[];
  places: Place[];
}

const NOT_FILL = `(?!${FILL}(?![\\p{L}\\p{N}_]))`;
/** 形と、塗りの色と、折りたたみの印。後ろの 2 つだけを書いたときは、形には入れない。 */
// @trace SPEC-DSL-023 SPEC-DSL-025
const MARKS =
  `\\s*(?:@(?!${COLLAPSED}(?![^\\s{]))${NOT_FILL}([^\\s{]+))?` +
  `\\s*(?:@(${FILL}(?:\\s*\\([^(){]*\\)|[^\\s{]*)))?\\s*(?:@([^\\s{]+))?\\s*`;
/** 行の形。3 番目が形、4 番目が塗り、5 番目が折りたたみの印、NODE の 6 番目が {。どの部分が id・ラベルかを、桁（indices）でも取り出せる。 */
export const GROUP = new RegExp(`^group\\s+(${ID_PATTERN})\\s*(?:\\[(.*)\\])?${MARKS}\\{$`, 'du');
export const NODE = new RegExp(`^(${ID_PATTERN})\\s*\\[(.*)\\]${MARKS}(\\{)?$`, 'du');
export const FIELD = /^(id|text)\s*:\s*(.*)$/d;
/** 矢印の端のラベルの、引用符の中。引用符は \\" と書く。 */
const QUOTED = '(?:[^"\\\\]|\\\\.)*';
/** 端のラベルを、あってもなくてもよいものとして書く、正規表現の一部。 */
export const END_LABEL = `(?:"${QUOTED}"\\s*)?`;
const END_LABEL_PART = `(?:"(${QUOTED})"\\s*)?`;
/** 表の id と . の後に書く、列。同じ名前の列が 2 つ以上あれば、上から何番目かを # で付ける。 */
const COLUMN = `(?:${ID_PATTERN}|"${QUOTED}")(?:#\\d+)?`;
/** 矢印の端に書けるもの。id か、表の列か、つながっていない印。 */
export const END_PATTERN = `(?:${ID_PATTERN}(?:\\.${COLUMN})?|\\${LOOSE})`;
const END_PART = `(${ID_PATTERN}|\\${LOOSE})(?:(?<!\\${LOOSE})\\.(${COLUMN}))?`;
// @trace SPEC-DSL-018 SPEC-DSL-021 SPEC-DSL-024
export const EDGE = new RegExp(
  `^${END_PART}\\s*${END_LABEL_PART}(${ARROW_PATTERN})\\s*${END_LABEL_PART}${END_PART}\\s*(?::\\s*(.*))?$`,
  'du',
);
/** EDGE の何番目が、矢印のどの部分か。 */
export const EDGE_PARTS = {
  source: 1,
  sourceColumn: 2,
  sourceLabel: 3,
  arrow: 4,
  targetLabel: 5,
  target: 6,
  targetColumn: 7,
  label: 8,
} as const;
/** 矢印の端が書いてある範囲。列も含む。 */
export function endSpan(found: RegExpExecArray, end: End): [number, number] | undefined {
  const [id, column] = [end, COLUMN_OF[end]].map((part) => found.indices?.[EDGE_PARTS[part]]);
  return id && [id[0], (column ?? id)[1]];
}
/** 多重度を書こうとしたらしい行。 */
const NEAR_COUNT = '[\\d.*nmNM|{}o]*';
const UNKNOWN_COUNT = new RegExp(
  `^${END_PATTERN}\\s+${END_LABEL}((${NEAR_COUNT})\\s*(-{1,3})\\s*(${NEAR_COUNT}))\\s+${END_LABEL}${END_PATTERN}\\s*(?::.*)?$`,
  'du',
);
const UNKNOWN_RELATION = new RegExp(
  `^${END_PATTERN}\\s+${END_LABEL}-([\\p{L}\\p{N}_]+)->\\s*${END_LABEL}${END_PATTERN}`,
  'du',
);
/** @ の後に書く、塗りの色。 */
const PAINT = new RegExp(`^${FILL}\\s*\\((.*)\\)$`, 'u');
/** 逆の順に書いた印。 */
const SWAPPED = /@collapsed\s+(@fill\s*\([^(){]*\))/du;
/** @ の後に書く、見本の指定。 */
export const LIKE = new RegExp(`^like\\((${ID_PATTERN})\\)$`, 'u');
export const REF = new RegExp(`^${ID_PATTERN}$`, 'du');

interface Mention {
  id: string;
  line: number;
  start: number;
}

export function unescapeLabel(label: string): string {
  return label.replace(/\\([n\\])/g, (_, c: string) => (c === 'n' ? '\n' : '\\'));
}

// @trace SPEC-DSL-001 SPEC-DSL-002 SPEC-DSL-003 SPEC-DSL-004 SPEC-DSL-006
export function parse(text: string): ParseResult {
  const nodes = new Map<string, DiagramNode>();
  const definedAt = new Map<string, number>();
  const edges: DiagramEdge[] = [];
  const errors: ParseError[] = [];
  const places: Place[] = [];
  const open: Mention[] = [];
  /** 開いている、要求・クラス・表。 */
  let card:
    | { node: DiagramNode; line: number; start: number; id?: string; text?: string }
    | undefined;
  const edgeEnds: Mention[] = [];
  /** 矢印の端に書いた列。id は列の書き方。 */
  const columns: (Mention & { edge: DiagramEdge; end: End })[] = [];
  const members: (Mention & { group: string })[] = [];
  /** @like(id) の id と、それを書いた図形。 */
  const likes: (Mention & { node: DiagramNode })[] = [];

  // @trace SPEC-VSC-016
  const fail = (line: number, start: number, length: number, message: string, fix?: string) =>
    errors.push({ line, start, end: start + length, message, ...(fix && { fix }) });

  /** 塗りの色を読む。 */
  // @trace SPEC-DSL-025
  const paint = (node: DiagramNode, found: RegExpExecArray, line: number, indent: number) => {
    const written = found[4];
    if (written === undefined) return;
    const at = indent + (found.indices?.[4]?.[0] ?? 0) - 1;
    const color = PAINT.exec(written)?.[1]?.trim();
    const wrong = (message: string, fix?: string) =>
      fail(line, at, written.length + 1, message, fix);
    if (!color) {
      wrong(t().fillForm);
      return;
    }
    const fill = readColor(color);
    if (fill === undefined) {
      const close = closestColor(color);
      const message = t().unknownColor(color, close, COLOR_NAMES.join(', '));
      wrong(message, close && `@${FILL}(${close})`);
    } else if (!isPaintable(node.shape)) wrong(t().notPaintable(node.shape as string));
    else if (fill) node.fill = fill;
  };
  /** 折りたたみの印を読む。ほかの言葉なら書き間違いにする。 */
  const mark = (node: DiagramNode, found: RegExpExecArray, line: number, indent: number) => {
    paint(node, found, line, indent);
    const written = found[5];
    if (written === COLLAPSED) node.collapsed = true;
    else if (written !== undefined) {
      const at = indent + (found.indices?.[5]?.[0] ?? 0) - 1;
      const color = found.indices?.[4];
      if (color && found[3] === undefined && resolveShape(written)) {
        const from = indent + color[0] - 1;
        const fix = `@${written} @${found[4]}`;
        fail(line, from, at + written.length + 1 - from, t().markOrder(fix), fix);
        return;
      }
      const fix = isNearCollapsed(written)
        ? `@${COLLAPSED}`
        : color
          ? undefined
          : nearFill(written);
      fail(line, at, written.length + 1, t().unknownMark(written), fix);
    }
  };
  const define = (node: DiagramNode, line: number, start: number) => {
    const first = definedAt.get(node.id);
    if (first !== undefined) {
      fail(line, start, node.id.length, t().alreadyDefined(node.id, first));
      return;
    }
    definedAt.set(node.id, line);
    nodes.set(node.id, node);
    places.push({ line: line - 1, lastLine: line - 1, id: node.id, isDefinition: true });
  };
  const closeCard = (node: DiagramNode, line: number) => {
    const place = places.find((p) => p.id === node.id && p.isDefinition);
    // 二重に定義した方なら、場所を持たない
    if (place && nodes.get(node.id) === node) place.lastLine = line - 1;
  };

  text.split(/\r?\n/).forEach((raw, index) => {
    const line = index + 1;
    const body = raw.trim();
    const indent = raw.length - raw.trimStart().length;
    // @trace SPEC-DSL-015 SPEC-DSL-017
    if (card?.node.members && body !== '}') {
      // UML では # も protected の印なので、コメントとはみなさない
      if (card.node.shape === 'table') {
        if (body.startsWith('#')) return;
        if (/^-{2,}$/.test(body)) {
          fail(line, indent, body.length, t().tableDivider);
          return;
        }
      }
      const text = tidy(unescapeLabel(body));
      const isTable = card.node.shape === 'table';
      const member = /^-{2,}$/.test(body) ? DIVIDER : isTable && text ? tidyColumn(text) : text;
      if (member !== '') card.node.members.push(member);
      return;
    }
    if (body === '' || body.startsWith('#')) return;
    // @trace SPEC-DSL-011
    if (card) {
      if (body === '}') {
        const { node, id, text } = card;
        closeCard(node, line);
        if (node.members) {
          card = undefined;
          return;
        }
        if (id === undefined || text === undefined) fail(line, indent, 1, t().requirementBody);
        else node.requirement = { id, text };
        card = undefined;
      } else {
        const field = FIELD.exec(body);
        const key = field?.[1] as 'id' | 'text' | undefined;
        if (!key || card[key] !== undefined) fail(line, indent, body.length, t().requirementField);
        else card[key] = unescapeLabel(field?.[2] ?? '');
      }
      return;
    }
    const parent = open.at(-1)?.id ?? null;

    const group = GROUP.exec(body);
    if (group) {
      const id = group[1] as string;
      const start = raw.indexOf(id, indent + 'group'.length);
      const found: DiagramNode = { id, label: unescapeLabel(group[2] ?? id), parent, group: true };
      const written = group[3];
      // @trace SPEC-DSL-019
      if (written === 'package') found.shape = written;
      else if (written !== undefined) {
        const at = indent + (group.indices?.[3]?.[0] ?? 0) - 1;
        const isPackage = closestShape(written) === 'package';
        const fix = isPackage
          ? '@package'
          : isNearCollapsed(written)
            ? `@${COLLAPSED}`
            : nearFill(written);
        fail(line, at, written.length + 1, t().groupShape(written), fix);
      }
      mark(found, group, line, indent);
      define(found, line, start);
      open.push({ id, line, start });
      return;
    }
    if (body === '}') {
      const closed = open.pop();
      if (!closed) fail(line, indent, 1, t().unmatchedBrace);
      else places.push({ line: index, lastLine: index, id: closed.id, isDefinition: false });
      return;
    }
    const edge = EDGE.exec(body);
    if (edge) {
      const partOf = (name: keyof typeof EDGE_PARTS) => edge[EDGE_PARTS[name]] ?? '';
      const startOf = (name: keyof typeof EDGE_PARTS) =>
        indent + (edge.indices?.[EDGE_PARTS[name]]?.[0] ?? 0);
      const [source, target, label] = [partOf('source'), partOf('target'), partOf('label')];
      const arrow = partOf('arrow') as Arrow;
      const targetStart = startOf('target');
      edgeEnds.push({ id: source, line, start: indent }, { id: target, line, start: targetStart });
      if (isRelation(arrow) && label) {
        fail(line, startOf('label'), label.length, t().relationLabel);
        return;
      }
      if (isJoint({ arrow }) && (source === LOOSE || target === LOOSE)) {
        const start = source === LOOSE ? indent : targetStart;
        fail(line, start, LOOSE.length, t().looseJoint);
        return;
      }
      const attached = ENDS.filter((end) => partOf(COLUMN_OF[end]) !== '');
      if (isJoint({ arrow }) && attached[0]) {
        const part = COLUMN_OF[attached[0]];
        fail(line, startOf(part), partOf(part).length, t().jointColumn);
        return;
      }
      const ends = END_LABELS.filter((end) => partOf(end) !== '');
      if (isJoint({ arrow }) && ends[0]) {
        fail(line, startOf(ends[0]) - 1, partOf(ends[0]).length + 2, t().jointEndLabel);
        return;
      }
      places.push({ line: index, lastLine: index, edge: edges.length, isDefinition: true });
      const found: DiagramEdge = { source, target, label: unescapeLabel(label), arrow };
      for (const end of ends) {
        const text = unquote(partOf(end)).trim();
        if (text !== '') found[end] = text;
      }
      for (const end of attached) {
        const part = COLUMN_OF[end];
        columns.push({ id: partOf(part), line, start: startOf(part), edge: found, end });
      }
      edges.push(found);
      return;
    }
    const unknown = UNKNOWN_RELATION.exec(body);
    if (unknown) {
      const start = unknown.indices?.[1]?.[0] ?? 0;
      const kind = unknown[1] as string;
      const close = closestRelation(kind);
      const message = t().unknownRelation(kind, close, KINDS.join(', '));
      fail(line, indent + start - 1, kind.length + 3, message, close && `-${close}->`);
      return;
    }
    const count = UNKNOWN_COUNT.exec(body);
    if (count && (count[2] || count[4])) {
      const [, written, start, dashes, end] = count as unknown as [
        string,
        string,
        string,
        string,
        string,
      ];
      const near = [closestCount(start), closestCount(end)];
      const fix = near.includes(undefined)
        ? undefined
        : `${near[0]}${dashes === '---' ? '---' : '--'}${near[1]}`;
      const at = indent + (count.indices?.[1]?.[0] ?? 0);
      fail(line, at, written.length, t().unknownCount(written, fix, COUNTS.join(', ')), fix);
      return;
    }
    const node = NODE.exec(body);
    if (node) {
      const id = node[1] as string;
      const written = node[3];
      const like = LIKE.exec(written ?? '')?.[1];
      const shape = written === undefined || like ? undefined : resolveShape(written);
      if (written !== undefined && !shape && !like) {
        const start = indent + (node.indices?.[3]?.[0] ?? 0) - 1;
        if (/^like(?![\p{L}\p{N}])/iu.test(written)) {
          fail(line, start, written.length + 1, t().likeForm);
          return;
        }
        const color = nearFill(written);
        const near = isNearCollapsed(written) ? COLLAPSED : closestShape(written);
        const close = color ?? (near && `@${near}`);
        fail(line, start, written.length + 1, t().unknownShape(written, close), close);
        return;
      }
      const found: DiagramNode = { id, label: unescapeLabel(node[2] ?? ''), parent, group: false };
      if (shape !== undefined) found.shape = shape;
      mark(found, node, line, indent);
      // @trace SPEC-DSL-022
      if (like) {
        found.like = like;
        const start = indent + (node.indices?.[3]?.[0] ?? 0) + 'like('.length;
        likes.push({ id: like, line, start, node: found });
      }
      if (hasRows(shape)) found.members = [];
      else if ((shape === 'requirement') !== Boolean(node[6])) {
        fail(line, indent, body.length, t().requirementBody);
        return;
      }
      if (node[6]) card = { node: found, line, start: indent };
      define(found, line, indent);
      return;
    }
    if (REF.test(body)) {
      if (parent === null) {
        fail(line, indent, body.length, t().idOutsideGroup);
      } else {
        members.push({ id: body, line, start: indent, group: parent });
        places.push({ line: index, lastLine: index, id: body, isDefinition: false });
      }
      return;
    }
    const swapped = SWAPPED.exec(body);
    if (swapped && /\]\s*@/.test(body)) {
      const fix = `${swapped[1]} @${COLLAPSED}`;
      fail(line, indent + swapped.index, swapped[0].length, t().markOrder(fix), fix);
      return;
    }
    fail(line, indent, body.length, t().unreadableLine);
  });

  if (card) {
    const { node, line, start } = card;
    fail(
      line,
      start,
      node.id.length,
      node.members ? t().rowsBody(node.shape as string) : t().requirementBody,
    );
  }
  for (const g of open) {
    fail(g.line, g.start, g.id.length, t().unclosedGroup(g.id));
  }

  for (const m of members) {
    const node = nodes.get(m.id);
    if (!node) {
      fail(m.line, m.start, m.id.length, t().undefinedId(m.id));
    } else if (contains(nodes, m.id, m.group)) {
      fail(m.line, m.start, m.id.length, t().groupInItself(m.id));
    } else if (node.parent !== null && node.parent !== m.group) {
      const message = t().alreadyInGroup(m.id, node.parent);
      fail(m.line, m.start, m.id.length, message);
    } else {
      node.parent = m.group;
    }
  }
  for (const e of edgeEnds) {
    if (e.id !== LOOSE && !nodes.has(e.id))
      fail(e.line, e.start, e.id.length, t().undefinedId(e.id));
  }

  for (const { id, line, start, edge, end } of columns) {
    const table = nodes.get(edge[end]);
    if (!table) continue;
    if (table.shape !== 'table') {
      fail(line, start, id.length, t().notTable(table.id));
      continue;
    }
    const refs = columnRefs(table.members ?? []);
    const ref = refs[findColumn(table.members ?? [], id)];
    if (ref !== undefined) edge[COLUMN_OF[end]] = ref;
    else {
      const names = (table.members ?? []).map(columnName);
      const close = refs[names.indexOf(closestName(readRef(id).name, names) ?? '')];
      fail(line, start, id.length, t().undefinedColumn(id, table.id, close), close);
    }
  }

  for (const { id, line, start, node } of likes) {
    const sample = nodes.get(id);
    if (!sample) fail(line, start, id.length, t().undefinedId(id));
    else if (sample.group || isCard(sample.shape)) fail(line, start, id.length, t().likeKind(id));
    else if (isCircular(nodes, node)) fail(line, start, id.length, t().likeItself(node.id));
  }

  errors.sort((a, b) => a.line - b.line || a.start - b.start);
  return { diagram: { nodes: [...nodes.values()], edges }, errors, places };
}

/** inner が outer 自身か、その中にあるか。 */
function contains(nodes: Map<string, DiagramNode>, outer: string, inner: string): boolean {
  for (let id: string | null = inner; id !== null; id = nodes.get(id)?.parent ?? null) {
    if (id === outer) return true;
  }
  return false;
}

/** 見本をたどると、自分に戻るか。 */
function isCircular(nodes: Map<string, DiagramNode>, node: DiagramNode): boolean {
  const seen = new Set<string>();
  for (let id = node.like; id !== undefined && !seen.has(id); id = nodes.get(id)?.like) {
    if (id === node.id) return true;
    seen.add(id);
  }
  return false;
}

/** 行ごとに、要求・クラス・表の { と } の間かどうか。 */
export function insideCards(lines: string[]): boolean[] {
  let isInside = false;
  return lines.map((raw) => {
    const body = raw.trim();
    if (isInside) {
      isInside = body !== '}';
      return isInside;
    }
    isInside = !body.startsWith('#') && NODE.exec(body)?.[6] !== undefined;
    return false;
  });
}
