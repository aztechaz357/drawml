import { closestCount, closestRelation, closestShape, resolveShape } from './icons';
import { tidy } from './label';
import { t } from './messages';
import {
  ARROW_PATTERN,
  type Arrow,
  COUNTS,
  DIVIDER,
  type Diagram,
  type DiagramEdge,
  type DiagramNode,
  hasRows,
  ID_PATTERN,
  isRelation,
  KINDS,
} from './model';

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

/** 行の形。どの部分が id・ラベルかを、桁（indices）でも取り出せる。 */
export const GROUP = new RegExp(`^group\\s+(${ID_PATTERN})\\s*(?:\\[(.*)\\])?\\s*\\{$`, 'du');
export const NODE = new RegExp(
  `^(${ID_PATTERN})\\s*\\[(.*)\\]\\s*(?:@([^\\s{]+))?\\s*(\\{)?$`,
  'du',
);
export const FIELD = /^(id|text)\s*:\s*(.*)$/d;
export const EDGE = new RegExp(
  `^(${ID_PATTERN})\\s*(${ARROW_PATTERN})\\s*(${ID_PATTERN})\\s*(?::\\s*(.*))?$`,
  'du',
);
/** 多重度を書こうとしたらしい行。 */
const NEAR_COUNT = '[\\d.*nmNM|{}o]*';
const UNKNOWN_COUNT = new RegExp(
  `^${ID_PATTERN}\\s+((${NEAR_COUNT})\\s*(-{1,3})\\s*(${NEAR_COUNT}))\\s+${ID_PATTERN}\\s*(?::.*)?$`,
  'du',
);
const UNKNOWN_RELATION = new RegExp(
  `^${ID_PATTERN}\\s+-([\\p{L}\\p{N}_]+)->\\s*${ID_PATTERN}`,
  'du',
);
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
  const members: (Mention & { group: string })[] = [];

  // @trace SPEC-VSC-016
  const fail = (line: number, start: number, length: number, message: string, fix?: string) =>
    errors.push({ line, start, end: start + length, message, ...(fix && { fix }) });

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
      const member = /^-{2,}$/.test(body) ? DIVIDER : tidy(unescapeLabel(body));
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
      define({ id, label: unescapeLabel(group[2] ?? id), parent, group: true }, line, start);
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
      const [, source, arrow, target] = edge as unknown as [string, string, Arrow, string];
      const targetStart = indent + (edge.indices?.[3]?.[0] ?? 0);
      edgeEnds.push({ id: source, line, start: indent }, { id: target, line, start: targetStart });
      if (isRelation(arrow) && edge[4]) {
        fail(line, raw.lastIndexOf(edge[4]), edge[4].length, t().relationLabel);
        return;
      }
      places.push({ line: index, lastLine: index, edge: edges.length, isDefinition: true });
      edges.push({ source, target, label: unescapeLabel(edge[4] ?? ''), arrow });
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
      const shape = written === undefined ? undefined : resolveShape(written);
      if (written !== undefined && !shape) {
        const start = indent + (node.indices?.[3]?.[0] ?? 0) - 1;
        const close = closestShape(written);
        const message = t().unknownShape(written, close);
        fail(line, start, written.length + 1, message, close && `@${close}`);
        return;
      }
      const found: DiagramNode = { id, label: unescapeLabel(node[2] ?? ''), parent, group: false };
      if (shape !== undefined) found.shape = shape;
      if (hasRows(shape)) found.members = [];
      else if ((shape === 'requirement') !== Boolean(node[4])) {
        fail(line, indent, body.length, t().requirementBody);
        return;
      }
      if (node[4]) card = { node: found, line, start: indent };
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
    if (!nodes.has(e.id)) fail(e.line, e.start, e.id.length, t().undefinedId(e.id));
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

/** 行ごとに、要求・クラス・表の { と } の間かどうか。 */
export function insideCards(lines: string[]): boolean[] {
  let isInside = false;
  return lines.map((raw) => {
    const body = raw.trim();
    if (isInside) {
      isInside = body !== '}';
      return isInside;
    }
    isInside = !body.startsWith('#') && NODE.exec(body)?.[4] !== undefined;
    return false;
  });
}
