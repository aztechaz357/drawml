import { isPaintable } from './color';
import {
  bodyOf,
  escapeLabel,
  escapeMember,
  fillMark,
  formatEdge,
  groupHead,
  marksOf,
  quoteLabel,
} from './formatter';
import { resolveShape } from './icons';
import { lineEdits } from './lines';
import {
  COLLAPSED,
  type DiagramEdge,
  type DiagramNode,
  type End,
  type EndLabel,
  type Shape,
} from './model';
import { EDGE, EDGE_PARTS, endSpan, FIELD, GROUP, NODE, parse, REF, unescapeLabel } from './parser';
import { isCard } from './sysml';

/** テキストの 1 行。グループ・要求・クラス・表なら、中の行と閉じる行も持つ。 */
export interface Item {
  kind: 'node' | 'group' | 'ref' | 'edge' | 'other';
  text: string;
  id?: string;
  children?: Item[];
  close?: string;
}

const indentOf = (text: string) => text.slice(0, text.length - text.trimStart().length);

/** 書いた体裁を残したまま行を書き換えるための、行の木。書き間違いのないテキストだけを扱う。 */
// @trace SPEC-PUL-001
export class Outline {
  readonly root: Item[] = [];
  /** 矢印の行。書いてある順。 */
  readonly edges: Item[] = [];
  private readonly definitions = new Map<string, Item>();
  private readonly refs = new Map<string, Item>();
  private readonly eol: string;

  constructor(text: string) {
    this.eol = text.includes('\r\n') ? '\r\n' : '\n';
    const open: Item[] = [];
    for (const line of text.split(/\r?\n/)) {
      const body = line.trim();
      const here = open.at(-1)?.children ?? this.root;
      const isCode = !body.startsWith('#');
      if (open.at(-1)?.kind === 'node' && body !== '}') {
        here.push({ kind: 'other', text: line });
        continue;
      }
      const id = isCode ? (GROUP.exec(body) ?? NODE.exec(body))?.[1] : undefined;
      if (isCode && body === '}') {
        const group = open.pop();
        if (group) group.close = line;
      } else if (id !== undefined) {
        const isGroup = GROUP.test(body);
        const item: Item = { kind: isGroup ? 'group' : 'node', text: line, id };
        if (isGroup || NODE.exec(body)?.[6]) {
          item.children = [];
          open.push(item);
        }
        this.definitions.set(id, item);
        here.push(item);
      } else if (isCode && EDGE.test(body)) {
        const item: Item = { kind: 'edge', text: line };
        this.edges.push(item);
        here.push(item);
      } else if (isCode && REF.test(body)) {
        const item: Item = { kind: 'ref', text: line, id: body };
        this.refs.set(body, item);
        here.push(item);
      } else {
        here.push({ kind: 'other', text: line });
      }
    }
  }

  toString(): string {
    const lines: string[] = [];
    const write = (items: Item[]) => {
      for (const item of items) {
        lines.push(item.text);
        if (item.children) write(item.children);
        if (item.close !== undefined) lines.push(item.close);
      }
    };
    write(this.root);
    return lines.join(this.eol);
  }

  has(id: string): boolean {
    return this.definitions.has(id);
  }

  setLabel(id: string, label: string): void {
    const item = this.definitions.get(id) as Item;
    const span = item.kind === 'group' ? GROUP : NODE;
    const range = this.range(item, span, 2);
    if (range) this.splice(item, range, escapeLabel(label));
    else {
      // 「group id {」のように、ラベルを省いているとき
      const end = this.range(item, span, 1)?.[1] ?? 0;
      this.splice(item, [end, end], ` [${escapeLabel(label)}]`);
    }
  }

  setShape(node: DiagramNode): void {
    const { id, shape } = node;
    const item = this.definitions.get(id) as Item;
    if (!isPaintable(shape)) this.setFill(id, undefined);
    if (item.kind === 'group') {
      this.setMark(item, 3, shape && `@${shape}`);
      return;
    }
    if (item.children) {
      item.text = item.text.trimEnd().slice(0, -1).trimEnd();
      delete item.children;
      delete item.close;
    }
    this.setMark(item, 3, shape && `@${shape}`);
    addBody(item, node);
  }

  /** 塗りの色を付け外しする。テキストで色を付けられない形に変えていれば、何もしない。 */
  // @trace SPEC-PUL-022
  setFill(id: string, fill: string | undefined): void {
    const item = this.definitions.get(id) as Item;
    const shape = item.kind === 'node' ? resolveShape(this.shapeOf(item) ?? '') : undefined;
    if (fill && !isPaintable(shape)) return;
    this.setMark(item, 4, fill && fillMark(fill));
  }

  /** 折りたたみの印を、形の後ろに付け外しする。 */
  // @trace SPEC-PUL-020
  setCollapsed(id: string, isCollapsed: boolean): void {
    const item = this.definitions.get(id) as Item;
    this.setMark(item, 5, isCollapsed ? `@${COLLAPSED}` : undefined);
  }

  /** ラベルの後ろの印（3 が形、4 が塗り、5 が折りたたみ）を 1 つだけ、足すか、書き換えるか、消す。 */
  private setMark(item: Item, part: 3 | 4 | 5, mark: string | undefined): void {
    const pattern = item.kind === 'group' ? GROUP : NODE;
    const range = this.range(item, pattern, part);
    if (range && mark) {
      this.splice(item, [range[0] - 1, range[1]], mark);
      return;
    }
    const brace = item.children ? /\s*\{\s*$/.exec(item.text) : null;
    const end = brace ? brace.index : item.text.trimEnd().length;
    if (range) {
      const rest = item.text.slice(range[1], end).trimStart();
      const head = item.text.slice(0, range[0] - 1);
      item.text = (rest ? head + rest : head.trimEnd()) + (brace ? ' {' : '');
    } else if (mark) {
      const next = [4, 5]
        .filter((n) => n > part)
        .flatMap((n) => this.range(item, pattern, n) ?? []);
      const at = next[0] === undefined ? undefined : next[0] - 1;
      if (at !== undefined) {
        this.splice(item, [at, at], `${mark} `);
        return;
      }
      const isFirst = [3, 4].every((n) => n >= part || !this.range(item, pattern, n));
      const gap = isFirst && item.kind === 'node' ? '  ' : ' ';
      item.text = item.text.slice(0, end) + gap + mark + (brace ? ' {' : '');
    }
  }

  /** 要求の中の欄を書き換える。 */
  // @trace SPEC-PUL-008
  setField(id: string, key: 'id' | 'text', value: string): void {
    const fields = this.definitions.get(id)?.children ?? [];
    const item = fields.find((f) => FIELD.exec(f.text.trim())?.[1] === key);
    const range = item && this.range(item, FIELD, 2);
    if (range) this.splice(item, range, escapeLabel(value));
  }

  /** クラスの行か表の列を書き換える。変わらない行・空行・コメントは、書いたまま残す。 */
  // @trace SPEC-PUL-013 SPEC-PUL-015
  setMembers(node: DiagramNode): void {
    const item = this.definitions.get(node.id) as Item;
    if (!item.children) {
      addBody(item, node);
      return;
    }
    const { children } = item;
    const { nodes } = parse(
      [`a [] @${this.shapeOf(item)} {`, ...children.map((c) => c.text), '}'].join('\n'),
    ).diagram;
    const isTable = this.shapeOf(item) === 'table';
    const isRow = (text: string) => text !== '' && !(isTable && text.startsWith('#'));
    const written = children.filter((c) => isRow(unescapeLabel(c.text).trim()));
    // 行がないときも行数が合うよう、先頭に空の行を置く
    const lines = (members: string[] = []) => ['', ...members.map(escapeMember)].join('\n');
    const edits = lineEdits(lines(nodes[0]?.members), lines(node.members));
    for (const edit of edits.reverse()) {
      const old = written.slice(edit.start - 1, edit.end - 1);
      const above = written[edit.start - 2];
      const near = old[0] ?? above ?? written[0];
      const indent = near ? indentOf(near.text) : `${indentOf(item.text)}  `;
      const at = old[0] ? children.indexOf(old[0]) : above ? children.indexOf(above) + 1 : 0;
      const added = edit.lines.map((text): Item => ({ kind: 'other', text: indent + text }));
      for (const gone of old) children.splice(children.indexOf(gone), 1);
      children.splice(at, 0, ...added);
    }
    if (edits.length > 0 && node.members?.length === 0 && children.every((c) => !c.text.trim())) {
      item.text = item.text.replace(/\s*\{\s*$/, '');
      delete item.children;
      delete item.close;
    }
  }

  /** 1 つにまとめて書いた、部品でできた図形か。中にノードを入れられない。 */
  isCard(id: string): boolean {
    const item = this.definitions.get(id);
    return item?.kind === 'node' && isCard(this.shapeOf(item));
  }

  private shapeOf(item: Item): Shape | undefined {
    return NODE.exec(item.text.trim())?.[3] as Shape | undefined;
  }

  /** 端は、列まで含めて（「表.列」の形で）書き換える。 */
  // @trace SPEC-PUL-014 SPEC-PUL-021
  setEdge(item: Item, name: Exclude<keyof DiagramEdge, `${End}Column`>, value: string): void {
    if (name === 'sourceLabel' || name === 'targetLabel') {
      this.setEndLabel(item, name, value);
      return;
    }
    const isEnd = name === 'source' || name === 'target';
    const range = isEnd ? this.endRange(item, name) : this.range(item, EDGE, EDGE_PARTS[name]);
    if (name !== 'label') {
      if (!range) return;
      const [before, after] = [item.text.slice(0, range[0]), item.text.slice(range[1])];
      // 「a->b」を「a-inherit->b」にすると、id の一部と紛れる
      const isSpaced = name === 'arrow' && /[\w*]/.test(value);
      const left = isSpaced && /\S$/.test(before) ? ' ' : '';
      const right = isSpaced && /^\S/.test(after) ? ' ' : '';
      this.splice(item, range, `${left}${value}${right}`);
    } else if (value === '') {
      const end = this.endRange(item, 'target')?.[1] ?? item.text.length;
      item.text = item.text.slice(0, end);
    } else if (range) {
      this.splice(item, range, escapeLabel(value));
    } else {
      const end = this.endRange(item, 'target')?.[1] ?? item.text.length;
      item.text = `${item.text.slice(0, end)} : ${escapeLabel(value)}`;
    }
  }

  // @trace SPEC-PUL-016
  private setEndLabel(item: Item, name: EndLabel, value: string): void {
    const range = this.range(item, EDGE, EDGE_PARTS[name]);
    if (range && value !== '') {
      this.splice(item, range, quoteLabel(value).slice(1, -1));
    } else if (range) {
      const [before, after] = [item.text.slice(0, range[0] - 1), item.text.slice(range[1] + 1)];
      item.text = before + (/\S$/.test(before) ? after : after.trimStart());
    } else if (value !== '') {
      const isSource = name === 'sourceLabel';
      const at = isSource ? this.endRange(item, 'source')?.[1] : this.endRange(item, 'target')?.[0];
      if (at === undefined) return;
      const [before, after] = [item.text.slice(0, at), item.text.slice(at)];
      const left = /\S$/.test(before) ? ' ' : '';
      const right = /^\S/.test(after) ? ' ' : '';
      item.text = `${before}${left}${quoteLabel(value)}${right}${after}`;
    }
  }

  addNode(node: DiagramNode, parent: string | null): void {
    const marks = marksOf(node);
    const item: Item = node.group
      ? { kind: 'group', id: node.id, text: groupHead(node), children: [], close: '}' }
      : {
          kind: 'node',
          id: node.id,
          text: `${node.id} [${escapeLabel(node.label)}]${marks && `  ${marks}`}`,
        };
    addBody(item, node);
    this.definitions.set(node.id, item);
    this.insert(item, parent);
  }

  addEdge(edge: DiagramEdge): void {
    const item: Item = { kind: 'edge', text: formatEdge(edge) };
    const last = this.root.findLastIndex((i) => i.kind === 'edge');
    if (last >= 0) {
      this.root.splice(last + 1, 0, item);
    } else {
      const end = this.endOfRoot();
      this.root.splice(end, 0, ...(end > 0 ? [blank(), item] : [item]));
    }
    this.edges.push(item);
  }

  removeEdge(item: Item): void {
    this.detach(item);
  }

  /** ノードの行を消す。グループなら枠の行だけを消し、中の行は外に出す。 */
  removeNode(id: string): void {
    const item = this.definitions.get(id) as Item;
    const ref = this.refs.get(id);
    if (ref) this.detach(ref);
    this.refs.delete(id);
    this.definitions.delete(id);
    const siblings = this.siblings(item);
    const depth = indentOf(item.text);
    // id だけの行は、グループの外には書けない
    const inside = item.kind === 'group' ? (item.children ?? []) : [];
    const freed = inside.filter((c) => siblings !== this.root || c.kind !== 'ref');
    for (const c of inside) {
      if (c.kind === 'ref' && !freed.includes(c)) this.refs.delete(c.id as string);
    }
    for (const c of freed) reindent(c, depth);
    siblings.splice(siblings.indexOf(item), 1, ...freed);
  }

  /** 所属を変える。移せない（自分の中に入る）ときは false。 */
  move(id: string, parent: string | null): boolean {
    const definition = this.definitions.get(id) as Item;
    const ref = this.refs.get(id);
    if (this.parentOf(id) === parent) return true;
    if (parent !== null && this.isCard(parent)) return false;
    for (let up = parent; up !== null; up = this.parentOf(up)) if (up === id) return false;

    const isOutside = this.siblings(definition) === this.root;
    if (ref) this.detach(ref);
    if (ref && isOutside) {
      if (parent === null) this.refs.delete(id);
      else this.insert(ref, parent);
      return true;
    }
    this.refs.delete(id);
    this.detach(definition);
    this.insert(definition, parent);
    return true;
  }

  /** ノードの行を、グループの書き方に変える。 */
  makeGroup(id: string): void {
    const item = this.definitions.get(id) as Item;
    if (item.kind === 'group') return;
    const range = this.range(item, NODE, 2) ?? [0, 0];
    const indent = indentOf(item.text);
    const shape = this.shapeOf(item) === 'package' ? ' @package' : '';
    const color = this.range(item, NODE, 4);
    const fill = color ? ` @${item.text.slice(...color)}` : '';
    const mark = this.range(item, NODE, 5) ? ` @${COLLAPSED}` : '';
    item.text = `${indent}group ${id} [${item.text.slice(...range)}]${shape}${fill}${mark} {`;
    item.kind = 'group';
    item.children = [];
    item.close = `${indent}}`;
  }

  private parentOf(id: string): string | null {
    const item = this.refs.get(id) ?? (this.definitions.get(id) as Item);
    for (const group of this.definitions.values()) {
      if (group.children?.includes(item)) return group.id ?? null;
    }
    return null;
  }

  private insert(item: Item, parent: string | null): void {
    if (parent === null) {
      reindent(item, '');
      const last = this.root.findLastIndex((i) => i.id !== undefined);
      const firstEdge = this.root.findIndex((i) => i.kind === 'edge');
      if (last >= 0) {
        const before = item.kind === 'group' ? [blank()] : [];
        this.root.splice(last + 1, 0, ...before, item);
      } else if (firstEdge >= 0) {
        this.root.splice(firstEdge, 0, item, blank());
      } else {
        this.root.splice(this.endOfRoot(), 0, item);
      }
      return;
    }
    this.makeGroup(parent);
    const group = this.definitions.get(parent) as Item;
    const children = group.children as Item[];
    const last = children.findLastIndex((i) => i.id !== undefined);
    const sample = children[last];
    reindent(item, sample ? indentOf(sample.text) : `${indentOf(group.text)}  `);
    children.splice(last >= 0 ? last + 1 : children.length, 0, item);
  }

  /** 最後の空行の前。 */
  private endOfRoot(): number {
    return this.root.findLastIndex((i) => i.text.trim() !== '') + 1;
  }

  private siblings(item: Item): Item[] {
    for (const group of this.definitions.values()) {
      if (group.children?.includes(item)) return group.children;
    }
    return this.root;
  }

  private detach(item: Item): void {
    const siblings = this.siblings(item);
    const at = siblings.indexOf(item);
    if (at >= 0) siblings.splice(at, 1);
  }

  /** 矢印の行の中で、端が書いてある桁。列も含む。 */
  private endRange(item: Item, end: End): [number, number] | undefined {
    const found = EDGE.exec(item.text.trim());
    const span = found && endSpan(found, end);
    const indent = indentOf(item.text).length;
    return span ? [span[0] + indent, span[1] + indent] : undefined;
  }

  /** 行の中で、その部分がある桁。書かれていなければ undefined。 */
  private range(item: Item, pattern: RegExp, part: number): [number, number] | undefined {
    const found = pattern.exec(item.text.trim())?.indices?.[part];
    const indent = indentOf(item.text).length;
    return found && [found[0] + indent, found[1] + indent];
  }

  private splice(item: Item, [start, end]: [number, number], value: string): void {
    item.text = item.text.slice(0, start) + value + item.text.slice(end);
  }
}

function addBody(item: Item, node: DiagramNode): void {
  const indent = indentOf(item.text);
  const body = bodyOf(node, indent);
  if (!body) return;
  item.text = `${item.text} {`;
  item.children = body.map((text) => ({ kind: 'other', text }));
  item.close = `${indent}}`;
}

const blank = (): Item => ({ kind: 'other', text: '' });

/** 字下げを変える。中の行も同じだけずらす。 */
function reindent(item: Item, indent: string): void {
  const before = indentOf(item.text);
  const shift = (text: string) =>
    text.startsWith(before) ? indent + text.slice(before.length) : text;
  const visit = (i: Item) => {
    i.text = shift(i.text);
    if (i.close !== undefined) i.close = shift(i.close);
    i.children?.forEach(visit);
  };
  visit(item);
}
