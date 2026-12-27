import { inflateRawSync } from 'node:zlib';
import { DOMParser, type Document, type Element, XMLSerializer } from '@xmldom/xmldom';
import { t } from './messages';

export class DrawioError extends Error {}

/** 何も描いていない図。 */
export const EMPTY = `<mxfile host="drawml">
  <diagram name="Page-1" id="page-1">
    <mxGraphModel grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1169" pageHeight="827" math="0" shadow="0">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
`;

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 図形 1 つまたは線 1 本。UserObject で包まれていれば、id とラベルは外側が持つ。 */
// @trace SPEC-EXT-006
export class Cell {
  constructor(
    readonly outer: Element,
    readonly inner: Element,
  ) {}

  get id(): string {
    return this.outer.getAttribute('id') ?? '';
  }
  set id(id: string) {
    this.outer.setAttribute('id', id);
  }
  get label(): string {
    return this.outer.getAttribute(this.labelName) ?? '';
  }
  set label(value: string) {
    this.outer.setAttribute(this.labelName, value);
  }
  get style(): string {
    return this.inner.getAttribute('style') ?? '';
  }
  set style(style: string) {
    this.inner.setAttribute('style', style);
  }
  get isVertex(): boolean {
    return this.inner.getAttribute('vertex') === '1';
  }
  get isEdge(): boolean {
    return this.inner.getAttribute('edge') === '1';
  }
  get isVisible(): boolean {
    return this.inner.getAttribute('visible') !== '0';
  }
  set isVisible(isVisible: boolean) {
    if (isVisible) this.inner.removeAttribute('visible');
    else this.inner.setAttribute('visible', '0');
  }
  get isCollapsed(): boolean {
    return this.inner.getAttribute('collapsed') === '1';
  }
  set isCollapsed(isCollapsed: boolean) {
    if (isCollapsed) this.inner.setAttribute('collapsed', '1');
    else this.inner.removeAttribute('collapsed');
  }
  /** 位置を、親の大きさに対する割合で決めているか。 */
  get isRelative(): boolean {
    return this.geometry?.getAttribute('relative') === '1';
  }
  get isHtml(): boolean {
    return /(^|;)html=1(;|$)/.test(this.style);
  }

  ref(name: 'parent' | 'source' | 'target'): string | null {
    return this.inner.getAttribute(name) || null;
  }
  setRef(name: 'parent' | 'source' | 'target', id: string): void {
    this.inner.setAttribute(name, id);
  }
  clearRef(name: 'source' | 'target'): void {
    this.inner.removeAttribute(name);
  }

  get rect(): Rect {
    const g = this.geometry;
    const num = (name: string) => Number(g?.getAttribute(name) ?? 0) || 0;
    return { x: num('x'), y: num('y'), width: num('width'), height: num('height') };
  }
  set rect(rect: Rect) {
    const g = this.geometry ?? this.newGeometry();
    for (const key of ['x', 'y', 'width', 'height'] as const) {
      g.setAttribute(key, String(Math.round(rect[key] * 100) / 100));
    }
  }

  /** 枠を畳んでいれば開いたときの、開いていれば畳んだときの位置と大きさ。 */
  get alternateBounds(): Rect | undefined {
    const r = this.alternateElement;
    const num = (name: string) => Number(r?.getAttribute(name) ?? 0) || 0;
    return r && { x: num('x'), y: num('y'), width: num('width'), height: num('height') };
  }
  set alternateBounds(rect: Rect) {
    let r = this.alternateElement;
    if (!r) {
      r = (this.inner.ownerDocument as Document).createElement('mxRectangle');
      (this.geometry ?? this.newGeometry()).appendChild(r);
    }
    for (const key of ['x', 'y', 'width', 'height'] as const)
      r.setAttribute(key, String(rect[key]));
    r.setAttribute('as', 'alternateBounds');
  }
  private get alternateElement(): Element | undefined {
    return Array.from(this.inner.getElementsByTagName('mxRectangle')).find(
      (r) => r.getAttribute('as') === 'alternateBounds',
    ) as Element | undefined;
  }

  /** 線の折れ点などを、まとめてずらす。 */
  shiftPoints(dx: number, dy: number): void {
    for (const p of Array.from(this.inner.getElementsByTagName('mxPoint'))) {
      if (p.getAttribute('as') === 'offset') continue;
      p.setAttribute('x', String(Number(p.getAttribute('x') ?? 0) + dx));
      p.setAttribute('y', String(Number(p.getAttribute('y') ?? 0) + dy));
    }
  }

  /** 線の折れ点。 */
  get points(): Point[] {
    const list = this.inner.getElementsByTagName('Array')[0];
    return Array.from(list?.getElementsByTagName('mxPoint') ?? []).map((p) => ({
      x: Number(p.getAttribute('x') ?? 0),
      y: Number(p.getAttribute('y') ?? 0),
    }));
  }
  set points(points: Point[]) {
    this.clearPoints();
    const doc = this.inner.ownerDocument as Document;
    const list = doc.createElement('Array');
    list.setAttribute('as', 'points');
    for (const { x, y } of points) {
      const p = doc.createElement('mxPoint');
      p.setAttribute('x', String(Math.round(x)));
      p.setAttribute('y', String(Math.round(y)));
      list.appendChild(p);
    }
    this.geometry?.appendChild(list);
  }

  /** 線の折れ点を消して、引き直させる。 */
  clearPoints(): void {
    for (const a of Array.from(this.inner.getElementsByTagName('Array')))
      a.parentNode?.removeChild(a);
  }

  /** 線の、つながっていない端の位置。 */
  terminal(end: 'source' | 'target'): Point | undefined {
    const p = this.terminalElement(end);
    return p && { x: Number(p.getAttribute('x') ?? 0), y: Number(p.getAttribute('y') ?? 0) };
  }
  setTerminal(end: 'source' | 'target', { x, y }: Point): void {
    let p = this.terminalElement(end);
    if (!p) {
      const g = this.geometry ?? this.newGeometry();
      p = (this.inner.ownerDocument as Document).createElement('mxPoint');
      p.setAttribute('as', `${end}Point`);
      g.insertBefore(p, g.firstChild);
    }
    p.setAttribute('x', String(Math.round(x * 100) / 100));
    p.setAttribute('y', String(Math.round(y * 100) / 100));
  }
  private terminalElement(end: 'source' | 'target'): Element | undefined {
    return Array.from(this.inner.getElementsByTagName('mxPoint')).find(
      (p) => p.getAttribute('as') === `${end}Point`,
    ) as Element | undefined;
  }

  private get labelName(): string {
    return this.outer === this.inner ? 'value' : 'label';
  }
  private get geometry(): Element | undefined {
    return this.inner.getElementsByTagName('mxGeometry')[0] as Element | undefined;
  }
  private newGeometry(): Element {
    const g = (this.inner.ownerDocument as Document).createElement('mxGeometry');
    g.setAttribute('as', 'geometry');
    this.inner.appendChild(g);
    return g;
  }
}

/** .drawio ファイルの最初のページ。 */
export class DrawioFile {
  readonly cells = new Map<string, Cell>();

  private constructor(
    private readonly source: string,
    private readonly doc: Document,
    private readonly root: Element,
    readonly pages: number,
    /** mxfile がなく、図の中身だけのファイルか。 */
    readonly isBare = false,
  ) {
    for (const outer of childElements(root)) {
      const inner =
        outer.tagName === 'mxCell'
          ? outer
          : childElements(outer).find((e) => e.tagName === 'mxCell');
      if (!inner) continue;
      const cell = new Cell(outer, inner);
      this.cells.set(cell.id, cell);
    }
  }

  // @trace SPEC-EXT-001 SPEC-EXT-008
  static parse(source: string): DrawioFile {
    const text = source.trim() === '' ? EMPTY : source;
    const doc = parseXml(text);
    const top = doc.documentElement as Element;
    if (top.tagName === 'mxGraphModel') return new DrawioFile(text, doc, rootOf(top), 1, true);
    if (top.tagName !== 'mxfile') {
      throw new DrawioError(t().notDrawio);
    }
    const pages = childElements(top).filter((e) => e.tagName === 'diagram');
    const page = pages[0];
    if (!page) throw new DrawioError(t().noPage);
    let model = childElements(page).find((e) => e.tagName === 'mxGraphModel');
    if (!model) {
      model = doc.importNode(inflate(page.textContent ?? ''), true);
      while (page.firstChild) page.removeChild(page.firstChild);
      page.appendChild(model);
      top.removeAttribute('compressed');
    }
    return new DrawioFile(text, doc, rootOf(model), pages.length);
  }

  /** 新しい図形や線を置くレイヤーの id。 */
  get defaultLayer(): string {
    for (const cell of this.cells.values()) if (this.isLayer(cell)) return cell.id;
    throw new DrawioError(t().noLayer);
  }

  isLayer(cell: Cell): boolean {
    const parent = cell.ref('parent');
    return (
      parent !== null &&
      this.cells.get(parent)?.ref('parent') === null &&
      !cell.isVertex &&
      !cell.isEdge
    );
  }

  /** 線の上に置いたラベルなどか。 */
  isOnEdge(cell: Cell): boolean {
    const parent = this.cells.get(cell.ref('parent') ?? '');
    return parent !== undefined && (parent.isEdge || (parent.isVertex && this.isOnEdge(parent)));
  }

  /** ファイルに書かれている順。 */
  inOrder(): Cell[] {
    const position = new Map(childElements(this.root).map((e, i) => [e, i]));
    const at = (c: Cell) => position.get(c.outer) ?? 0;
    return [...this.cells.values()].sort((a, b) => at(a) - at(b));
  }

  children(id: string): Cell[] {
    return [...this.cells.values()].filter((c) => c.ref('parent') === id);
  }

  /** ページの左上を基準にした位置。 */
  absolute(cell: Cell): Rect {
    const rect = cell.rect;
    let parent = this.cells.get(cell.ref('parent') ?? '');
    while (parent?.isVertex) {
      rect.x += parent.rect.x;
      rect.y += parent.rect.y;
      parent = this.cells.get(parent.ref('parent') ?? '');
    }
    return rect;
  }

  addVertex(id: string, value: string, style: string, parent: string, rect: Rect): Cell {
    const cell = this.add({ id, value, style, parent, vertex: '1' });
    cell.rect = rect;
    return cell;
  }

  /** 親の左上から offset だけ離して留めた図形を足す。 */
  addPinned(
    id: string,
    value: string,
    style: string,
    parent: string,
    { width, height }: { width: number; height: number },
    offset: Point,
  ): Cell {
    const cell = this.add({ id, value, style, parent, vertex: '1' });
    const g = this.doc.createElement('mxGeometry');
    const p = this.doc.createElement('mxPoint');
    const set = (e: Element, values: Record<string, string | number>) => {
      for (const [k, v] of Object.entries(values)) e.setAttribute(k, String(v));
    };
    set(g, { width, height, relative: 1, as: 'geometry' });
    set(p, { ...offset, as: 'offset' });
    g.appendChild(p);
    cell.inner.appendChild(g);
    return cell;
  }

  /** source と target は、つながない端なら undefined。 */
  addEdge(
    value: string,
    style: string,
    source: string | undefined,
    target: string | undefined,
  ): Cell {
    let n = this.cells.size;
    while (this.cells.has(`edge-${n}`)) n++;
    const parent = this.defaultLayer;
    const ends = { ...(source && { source }), ...(target && { target }) };
    const cell = this.add({ id: `edge-${n}`, value, style, parent, ...ends, edge: '1' });
    const g = this.doc.createElement('mxGeometry');
    g.setAttribute('relative', '1');
    g.setAttribute('as', 'geometry');
    cell.inner.appendChild(g);
    return cell;
  }

  /** 線の上にラベルを置く。at は、線の始点が -1、中央が 0、終点が 1。 */
  addLabel(edge: Cell, value: string, style: string, at: number): Cell {
    let n = 1;
    while (this.cells.has(`${edge.id}-label-${n}`)) n++;
    const id = `${edge.id}-label-${n}`;
    const cell = this.add({ id, value, style, parent: edge.id, vertex: '1', connectable: '0' });
    const g = this.doc.createElement('mxGeometry');
    g.setAttribute('x', String(at));
    g.setAttribute('relative', '1');
    g.setAttribute('as', 'geometry');
    cell.inner.appendChild(g);
    return cell;
  }

  /** 図形を、別の図形のすぐ前（重なりの下側）に移す。 */
  moveBefore(cell: Cell, anchor: Cell): void {
    this.detach(cell);
    this.root.insertBefore(cell.outer, anchor.outer);
    const space = anchor.outer.previousSibling?.previousSibling;
    if (space?.nodeType === 3) {
      this.root.insertBefore(this.doc.createTextNode(space.nodeValue ?? ''), anchor.outer);
    }
  }

  /** 渡した順に並べ直す。すでにその順なら触らない。動かしたら true。 */
  moveInOrder(cells: Cell[]): boolean {
    let isMoved = false;
    for (let i = cells.length - 2; i >= 0; i--) {
      const [cell, next] = [cells[i] as Cell, cells[i + 1] as Cell];
      const order = this.inOrder();
      if (order.indexOf(cell) < order.indexOf(next)) continue;
      this.moveBefore(cell, next);
      isMoved = true;
    }
    return isMoved;
  }

  /** 図形を消す。中身の図形・線の上のラベルも消える。 */
  remove(cell: Cell): void {
    for (const child of this.children(cell.id)) this.remove(child);
    this.detach(cell);
    this.cells.delete(cell.id);
  }

  rename(ids: Map<string, string>): void {
    for (const cell of [...this.cells.values()]) {
      for (const name of ['parent', 'source', 'target'] as const) {
        const next = ids.get(cell.ref(name) ?? '');
        if (next !== undefined) cell.setRef(name, next);
      }
      const id = ids.get(cell.id);
      if (id !== undefined) cell.id = id;
    }
    const all = [...this.cells.values()];
    this.cells.clear();
    for (const cell of all) this.cells.set(cell.id, cell);
  }

  /** XML にする。空白や改行の書き方は、読み込んだファイルに合わせる。 */
  serialize(): string {
    let xml = new XMLSerializer().serializeToString(this.doc);
    if (/[^\s/] \/>/.test(this.source) || !this.source.includes('/>')) {
      xml = xml.replace(/([^\s])\/>/g, '$1 />');
    }
    const newline = /&#(10|x[aA]);/.exec(this.source)?.[0] ?? '&#10;';
    xml = xml.replace(/&#xA;/gi, newline);
    return this.source.endsWith('\n') && !xml.endsWith('\n') ? `${xml}\n` : xml;
  }

  /** 直前の空白ごと外す。 */
  private detach(cell: Cell): void {
    const space = cell.outer.previousSibling;
    if (space?.nodeType === 3 && (space.nodeValue ?? '').trim() === '')
      this.root.removeChild(space);
    this.root.removeChild(cell.outer);
  }

  private add(attributes: Record<string, string>): Cell {
    const element = this.doc.createElement('mxCell');
    for (const [k, v] of Object.entries(attributes)) element.setAttribute(k, v);
    const last = this.root.lastChild;
    const tail = last?.nodeType === 3 ? last : null;
    const first = this.root.firstChild;
    if (first?.nodeType === 3) {
      this.root.insertBefore(this.doc.createTextNode(first.nodeValue ?? ''), tail);
    }
    this.root.insertBefore(element, tail);
    const cell = new Cell(element, element);
    this.cells.set(cell.id, cell);
    return cell;
  }
}

function childElements(parent: Element): Element[] {
  return Array.from(parent.childNodes).filter((n): n is Element => n.nodeType === 1);
}

function parseXml(text: string): Document {
  try {
    const onError = (level: string, message: string) => {
      if (level !== 'warning') throw new Error(message);
    };
    return new DOMParser({ onError }).parseFromString(text, 'text/xml');
  } catch {
    throw new DrawioError(t().notXml);
  }
}

function rootOf(model: Element): Element {
  const root = childElements(model).find((e) => e.tagName === 'root');
  if (!root) throw new DrawioError(t().noRoot);
  return root;
}

function inflate(packed: string): Element {
  let xml: string;
  try {
    xml = decodeURIComponent(inflateRawSync(Buffer.from(packed.trim(), 'base64')).toString('utf8'));
  } catch {
    throw new DrawioError(t().cannotInflate);
  }
  return parseXml(xml).documentElement as Element;
}
