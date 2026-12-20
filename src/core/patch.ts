import { type Cell, DrawioFile, type Rect } from './drawio';
import { edgeLabelCell, readDiagram } from './extract';
import { labelToText, replaceLabel } from './label';
import { defaultSize, header, place, route } from './layout';
import type { Diagram, DiagramEdge, DiagramNode } from './model';
import {
  arrowOf,
  DEFAULT_GROUP_STYLE,
  hasFlag,
  newEdgeStyle,
  newNodeStyle,
  shapeOf,
  styleValue,
  withArrow,
  withShape,
} from './style';

export interface PatchResult {
  xml: string;
  changed: boolean;
  warnings: string[];
}

/**
 * テキストで変えたところだけを図に書き込む。
 *
 * base は前回反映したテキスト。base と next の違いを、人がテキストで変えたところとみなす。
 * base がなければ、図の今の内容を base とみなし、削除だけを止める。
 */
export function patch(source: string, next: Diagram, base?: Diagram): PatchResult {
  return new Patcher(source, next, source.trim() === '' ? undefined : base).run();
}

class Patcher {
  private readonly file: DrawioFile;
  private readonly nowNodes: Map<string, DiagramNode>;
  private readonly baseNodes: Map<string, DiagramNode>;
  private readonly nextNodes: Map<string, DiagramNode>;
  private readonly now: ReturnType<typeof readDiagram>;
  private readonly warnings: string[] = [];
  /** テキストにあるが、図に書かないと決めたノード。 */
  private readonly skipped = new Set<string>();
  private readonly pending = new Set<string>();
  private readonly freshGroups = new Set<string>();
  private readonly anchors = new Map<string, Rect>();
  private readonly freshEdges = new Map<DiagramEdge, Cell>();
  private changed = false;

  constructor(
    private readonly source: string,
    private readonly next: Diagram,
    private readonly base: Diagram | undefined,
  ) {
    this.file = DrawioFile.parse(source);
    this.now = readDiagram(this.file);
    const index = (d: Diagram) => new Map(d.nodes.map((n) => [n.id, n]));
    this.nowNodes = index(this.now.diagram);
    this.baseNodes = base ? index(base) : this.nowNodes;
    this.nextNodes = index(next);
  }

  run(): PatchResult {
    const nodes = this.parentsFirst();
    for (const node of nodes) this.create(node);
    for (const node of nodes) this.update(node);
    const staleEdges = this.updateEdges();
    this.removeStale(staleEdges);
    const lanes = place(this.file, this.next.edges, {
      pending: this.pending,
      freshGroups: this.freshGroups,
      anchors: this.anchors,
    });
    route(this.file, lanes, this.freshEdges);
    this.putGroupsUnderChildren();
    return {
      xml: this.changed ? this.file.serialize() : this.source,
      changed: this.changed,
      warnings: this.warnings,
    };
  }

  private parentsFirst(): DiagramNode[] {
    const done = new Set<string>();
    const result: DiagramNode[] = [];
    const add = (node: DiagramNode) => {
      if (done.has(node.id)) return;
      done.add(node.id);
      const parent = this.nextNodes.get(node.parent ?? '');
      if (parent) add(parent);
      result.push(node);
    };
    this.next.nodes.forEach(add);
    return result;
  }

  private create(node: DiagramNode): void {
    const existing = this.file.cells.get(node.id);
    if (existing?.isVertex) return;
    if (existing) {
      const role = existing.isEdge ? '線' : 'レイヤー';
      this.skip(
        node.id,
        `「${node.id}」は図の中で${role}の id に使われているため、反映しませんでした`,
      );
      return;
    }
    if (this.base && this.baseNodes.has(node.id)) {
      this.skip(node.id, `「${node.id}」は Draw.io 側で消されているため、反映しませんでした`);
      return;
    }
    const style = node.group ? DEFAULT_GROUP_STYLE : newNodeStyle(node.shape);
    const size = node.group ? { width: 200, height: 120 } : defaultSize(node);
    const { value } = replaceLabel('', node.label, true);
    this.file.addVertex(node.id, value, style, this.parentId(node), { x: 0, y: 0, ...size });
    this.pending.add(node.id);
    if (node.group) this.freshGroups.add(node.id);
    this.changed = true;
  }

  private skip(id: string, warning: string): void {
    this.skipped.add(id);
    this.warnings.push(warning);
  }

  /** 図の中での親。グループの外なら、今いるレイヤーか最初のレイヤー。 */
  private parentId(node: DiagramNode): string {
    if (node.parent !== null && !this.skipped.has(node.parent)) return node.parent;
    let cell = this.file.cells.get(node.id);
    while (cell?.isVertex) cell = this.file.cells.get(cell.ref('parent') ?? '');
    return cell?.id ?? this.file.defaultLayer;
  }

  private update(node: DiagramNode): void {
    if (this.skipped.has(node.id) || this.pending.has(node.id)) return;
    const cell = this.file.cells.get(node.id) as Cell;
    const before = this.baseNodes.get(node.id) ?? this.nowNodes.get(node.id);

    if (node.label !== before?.label) this.setLabel(cell, node.label, `「${node.id}」`);
    if (
      node.shape &&
      node.shape !== before?.shape &&
      (shapeOf(cell.style) ?? 'rect') !== node.shape
    ) {
      cell.style = withShape(cell.style, node.shape);
      this.changed = true;
    }
    if (node.group && !before?.group && !hasFlag(cell.style, 'swimlane')) {
      if (styleValue(cell.style, 'container') !== '1') {
        cell.style = `${cell.style.replace(/;?$/, ';')}container=1;collapsible=0;verticalAlign=top;`;
        this.changed = true;
      }
    }
    if (node.parent !== (before?.parent ?? null)) this.move(cell, this.parentId(node));
  }

  private setLabel(cell: Cell, text: string, name: string): void {
    if (labelToText(cell.label, cell.isHtml) === text) return;
    const { value, lostFormat } = replaceLabel(cell.label, text, cell.isHtml);
    cell.label = value;
    this.changed = true;
    if (lostFormat) {
      this.warnings.push(`${name}のラベルの、一部だけの装飾（太字・色など）が消えました`);
    }
  }

  private move(cell: Cell, parent: string): void {
    if (cell.ref('parent') === parent) return;
    const absolute = this.file.absolute(cell);
    const target = this.file.cells.get(parent) as Cell;
    cell.setRef('parent', parent);
    this.changed = true;
    if (this.freshGroups.has(parent)) {
      this.anchors.set(cell.id, absolute);
      return;
    }
    const origin = target.isVertex ? this.file.absolute(target) : { x: 0, y: 0 };
    const rect = { ...absolute, x: absolute.x - origin.x, y: absolute.y - origin.y };
    cell.rect = rect;
    if (target.isVertex && !this.fits(cell, target)) this.pending.add(cell.id);
  }

  /** 移した先の枠の中にあり、ほかの中身と重ならないか。 */
  private fits(cell: Cell, group: Cell): boolean {
    const r = cell.rect;
    const frame = group.rect;
    const inFrame =
      r.x >= 0 &&
      r.y >= header(group) &&
      r.x + r.width <= frame.width &&
      r.y + r.height <= frame.height;
    return (
      inFrame &&
      this.file
        .children(group.id)
        .filter((c) => c.isVertex && c !== cell && !this.pending.has(c.id))
        .every(({ rect: o }) => {
          const apartX = r.x >= o.x + o.width || o.x >= r.x + r.width;
          return apartX || r.y >= o.y + o.height || o.y >= r.y + r.height;
        })
    );
  }

  /** 矢印を反映し、テキストから消された線を返す。 */
  private updateEdges(): Cell[] {
    const now = this.now.diagram.edges;
    const base = this.base?.edges ?? now;
    const next = this.next.edges;
    const baseToNow = this.base ? matchEdges(base, now) : new Map(now.map((_, i) => [i, i]));
    const nextToBase = matchEdges(next, base, true);
    const usedNow = new Set(baseToNow.values());
    const restNow = now.map((e, i) => ({ e, i })).filter(({ i }) => !usedNow.has(i));

    next.forEach((edge, i) => {
      const name = `「${edge.source} ${edge.arrow} ${edge.target}」`;
      const b = nextToBase.get(i);
      const missing = this.skipped.has(edge.source) || this.skipped.has(edge.target);
      if (b !== undefined) {
        const cell = this.now.edgeCells[baseToNow.get(b) ?? -1];
        if (!cell || missing) {
          this.warnings.push(`${name}は Draw.io 側で消されているため、反映しませんでした`);
          return;
        }
        this.updateEdge(cell, edge, base[b] as DiagramEdge, name);
        return;
      }
      if (missing) {
        this.warnings.push(`${name}は、つなぐ相手が図にないため、反映しませんでした`);
        return;
      }
      // 同じ線が Draw.io 側でも足されていれば、二重に作らない
      const same = restNow.findIndex(({ e }) => samePair(e, edge) && e.label === edge.label);
      if (same >= 0) {
        restNow.splice(same, 1);
        return;
      }
      const { value } = replaceLabel('', edge.label, true);
      const style = newEdgeStyle(edge.arrow);
      this.freshEdges.set(edge, this.file.addEdge(value, style, edge.source, edge.target));
      this.changed = true;
    });

    const keptBase = new Set(nextToBase.values());
    return [...baseToNow]
      .filter(([b]) => !keptBase.has(b))
      .map(([, n]) => this.now.edgeCells[n] as Cell);
  }

  private updateEdge(cell: Cell, edge: DiagramEdge, before: DiagramEdge, name: string): void {
    if (edge.label !== before.label) {
      this.setLabel(edgeLabelCell(this.file, cell), edge.label, name);
    }
    if (edge.arrow !== before.arrow && arrowOf(cell.style) !== edge.arrow) {
      cell.style = withArrow(cell.style, edge.arrow);
      this.changed = true;
    }
    for (const end of ['source', 'target'] as const) {
      if (edge[end] === before[end] || cell.ref(end) === edge[end]) continue;
      cell.setRef(end, edge[end]);
      cell.clearPoints();
      this.changed = true;
    }
  }

  private removeStale(edges: Cell[]): void {
    const nodes = [...this.baseNodes.keys()].filter(
      (id) => !this.nextNodes.has(id) && this.file.cells.get(id)?.isVertex,
    );
    if (!this.base) {
      const count = nodes.length + edges.length;
      if (count > 0) {
        this.warnings.push(
          `テキストにないものが図に ${count} 個あります。前回の内容が分からないため、消さずに残しました`,
        );
      }
      return;
    }
    const stale = new Set(nodes);
    for (const id of nodes) this.rescueChildren(this.file.cells.get(id) as Cell, stale);
    for (const id of nodes) {
      const cell = this.file.cells.get(id);
      if (cell) this.file.remove(cell);
      this.changed = true;
    }
    for (const edge of edges) {
      if (this.file.cells.has(edge.id)) this.file.remove(edge);
      this.changed = true;
    }
    for (const c of [...this.file.cells.values()]) {
      if (c.isEdge && (stale.has(c.ref('source') ?? '') || stale.has(c.ref('target') ?? ''))) {
        this.file.remove(c);
      }
    }
  }

  /** 消すグループの中から、テキストが知らない図形と線を外に出す。 */
  private rescueChildren(group: Cell, stale: Set<string>): void {
    let home = this.file.cells.get(group.ref('parent') ?? '');
    while (home && stale.has(home.id)) home = this.file.cells.get(home.ref('parent') ?? '');
    const parent = home?.id ?? this.file.defaultLayer;
    const origin = home?.isVertex ? this.file.absolute(home) : { x: 0, y: 0 };
    const from = this.file.absolute(group);
    for (const child of this.file.children(group.id)) {
      if (stale.has(child.id)) continue;
      if (child.isVertex && this.nowNodes.has(child.id)) {
        const at = this.file.absolute(child);
        child.rect = { ...at, x: at.x - origin.x, y: at.y - origin.y };
        child.setRef('parent', parent);
      } else if (child.isEdge) {
        child.shiftPoints(from.x - origin.x, from.y - origin.y);
        child.setRef('parent', parent);
      }
    }
  }

  /** 後から作ったグループが、先にある中身を隠さないようにする。 */
  private putGroupsUnderChildren(): void {
    for (const id of [...this.freshGroups].reverse()) {
      const order = this.file.inOrder();
      const first = order.find((c) => c.ref('parent') === id);
      const group = this.file.cells.get(id) as Cell;
      if (first && order.indexOf(first) < order.indexOf(group)) this.file.moveBefore(group, first);
    }
  }
}

const samePair = (a: DiagramEdge, b: DiagramEdge) => a.source === b.source && a.target === b.target;

/**
 * 矢印どうしを対応づける（from の番号 → to の番号）。
 * 両端が同じものを、ラベルと矢印が近い順に選ぶ。retarget なら、最後に片方の端だけが違うものも選ぶ。
 */
function matchEdges(from: DiagramEdge[], to: DiagramEdge[], retarget = false): Map<number, number> {
  const matched = new Map<number, number>();
  const used = new Set<number>();
  const rules: ((a: DiagramEdge, b: DiagramEdge) => boolean)[] = [
    (a, b) => samePair(a, b) && a.label === b.label && a.arrow === b.arrow,
    (a, b) => samePair(a, b) && a.label === b.label,
    samePair,
  ];
  if (retarget) {
    rules.push(
      (a, b) =>
        (a.source === b.source || a.target === b.target) &&
        a.label === b.label &&
        a.arrow === b.arrow,
    );
  }
  for (const rule of rules) {
    from.forEach((a, i) => {
      if (matched.has(i)) return;
      const j = to.findIndex((b, k) => !used.has(k) && rule(a, b));
      if (j < 0) return;
      matched.set(i, j);
      used.add(j);
    });
  }
  return matched;
}
