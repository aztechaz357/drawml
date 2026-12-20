import { type Cell, DrawioFile, type Rect } from './drawio';
import { readDiagram } from './extract';
import { iconOf } from './icons';
import { addJoint, alignJoints, findJoints, Joint, labelOf, writtenBalls } from './joint';
import { labelToText, replaceLabel } from './label';
import { defaultSize, header, place } from './layout';
import { matchEdges, samePair } from './match';
import { t } from './messages';
import { canonical, type Diagram, type DiagramEdge, type DiagramNode, isJoint } from './model';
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
import { drawnLines, wire } from './wiring';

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
// @trace SPEC-PAT-001 SPEC-PAT-002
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
  /** 新しい線と、つなぎ替えた線。通り道をこれから決める。 */
  private readonly looseEdges = new Set<Cell>();
  /** 新しい接続。つなぐ図形の位置が決まってから作る。 */
  private readonly newJoints: DiagramEdge[] = [];
  /** 図にある接続の丸のうち、テキストに図形として書いていないもの。 */
  private readonly joints: Map<string, Joint>;
  private readonly next: Diagram;
  private readonly base: Diagram | undefined;
  private changed = false;

  constructor(
    private readonly source: string,
    next: Diagram,
    base: Diagram | undefined,
  ) {
    this.file = DrawioFile.parse(source);
    const balls = writtenBalls(this.file, next);
    const oriented = (d: Diagram) => ({ ...d, edges: d.edges.map(canonical) });
    this.next = oriented(next);
    this.base = base && oriented(alignJoints(this.file, base, balls));
    this.now = readDiagram(this.file, [], balls);
    const joints = findJoints(this.file).filter((j) => !balls.has(j.id));
    this.joints = new Map(joints.map((j) => [j.id, j]));
    const index = (d: Diagram) => new Map(d.nodes.map((n) => [n.id, n]));
    this.nowNodes = index(this.now.diagram);
    this.baseNodes = this.base ? index(this.base) : this.nowNodes;
    this.nextNodes = index(next);
  }

  run(): PatchResult {
    const drawn = drawnLines(this.file);
    const nodes = this.parentsFirst();
    for (const node of nodes) this.create(node);
    for (const node of nodes) this.update(node);
    const staleEdges = this.updateEdges();
    this.removeStale(staleEdges);
    place(this.file, this.next.edges, {
      pending: this.pending,
      freshGroups: this.freshGroups,
      anchors: this.anchors,
      lines: [...drawn].flatMap(([edge, line]) =>
        this.file.cells.has(edge.id) && !this.looseEdges.has(edge) ? [line] : [],
      ),
    });
    for (const edge of this.newJoints) {
      const { joint, loose } = addJoint(this.file, edge.source, edge.target);
      this.labelJoint(joint, edge.label, edge.source);
      for (const half of loose) this.looseEdges.add(half);
    }
    wire(this.file, this.looseEdges);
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

  // @trace SPEC-PAT-008 SPEC-PAT-018
  private create(node: DiagramNode): void {
    if (this.joints.has(node.id)) {
      this.skip(node.id, t().idOfJoint(node.id));
      return;
    }
    const existing = this.file.cells.get(node.id);
    if (existing?.isVertex) return;
    if (existing) {
      this.skip(node.id, existing.isEdge ? t().idOfEdge(node.id) : t().idOfLayer(node.id));
      return;
    }
    if (this.base && this.baseNodes.has(node.id)) {
      this.skip(node.id, t().deletedInDiagram(node.id));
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

  // @trace SPEC-PAT-007
  private update(node: DiagramNode): void {
    if (this.skipped.has(node.id) || this.pending.has(node.id)) return;
    const cell = this.file.cells.get(node.id) as Cell;
    const before = this.baseNodes.get(node.id) ?? this.nowNodes.get(node.id);

    if (node.label !== before?.label) this.setLabel(cell, node.label, `${node.id}`);
    if (
      node.shape &&
      node.shape !== before?.shape &&
      (shapeOf(cell.style) ?? 'rect') !== node.shape
    ) {
      const isIcon = iconOf(shapeOf(cell.style)) !== undefined;
      cell.style = withShape(cell.style, node.shape);
      if (isIcon || iconOf(node.shape)) this.resize(cell, defaultSize(node));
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

  /** アイコンは縦横の比が決まっているので、中心を保って大きさを合わせる。 */
  private resize(cell: Cell, { width, height }: { width: number; height: number }): void {
    const r = cell.rect;
    const x = r.x + (r.width - width) / 2;
    cell.rect = { x, y: r.y + (r.height - height) / 2, width, height };
  }

  private labelJoint(joint: Joint, label: string, name: string): void {
    const cell = joint.labelCell;
    if (cell === joint.ball && cell.label === '' && label !== '') joint.placeLabelOutside();
    this.setLabel(cell, label, name);
  }

  private setLabel(cell: Cell, text: string, name: string): void {
    if (labelToText(cell.label, cell.isHtml) === text) return;
    const { value, lostFormat } = replaceLabel(cell.label, text, cell.isHtml);
    cell.label = value;
    this.changed = true;
    if (lostFormat) {
      this.warnings.push(t().lostFormat(name));
    }
  }

  // @trace SPEC-PAT-003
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

  /** 矢印を反映し、テキストから消された線と接続を返す。 */
  private updateEdges(): (Cell | Joint)[] {
    const now = this.now.diagram.edges;
    const base = this.base?.edges ?? now;
    const next = this.next.edges;
    const baseToNow = this.base ? matchEdges(base, now) : new Map(now.map((_, i) => [i, i]));
    const nextToBase = matchEdges(next, base, true);
    const usedNow = new Set(baseToNow.values());
    const restNow = now.map((e, i) => ({ e, i })).filter(({ i }) => !usedNow.has(i));

    const replaced = new Set<number>();

    next.forEach((edge, i) => {
      const name = `${edge.source} ${edge.arrow} ${edge.target}`;
      const b = nextToBase.get(i);
      const missing = this.skipped.has(edge.source) || this.skipped.has(edge.target);
      if (b !== undefined) {
        const wire = this.now.wires[baseToNow.get(b) ?? -1];
        if (!wire || missing) {
          this.warnings.push(t().deletedInDiagram(name));
          return;
        }
        const before = base[b] as DiagramEdge;
        if (isJoint(edge) !== isJoint(before) && isJoint(edge) !== wire instanceof Joint) {
          // ふつうの矢印と接続は作りが違うので、作り直す
          replaced.add(b);
          this.addWire(edge);
        } else if (wire instanceof Joint) this.updateJoint(wire, edge, before, name);
        else this.updateEdge(wire, edge, before, name);
        return;
      }
      if (missing) {
        this.warnings.push(t().endMissing(name));
        return;
      }
      // 同じ線が Draw.io 側でも足されていれば、二重に作らない
      const same = restNow.findIndex(
        ({ e }) => samePair(e, edge) && e.label === edge.label && isJoint(e) === isJoint(edge),
      );
      if (same >= 0) {
        restNow.splice(same, 1);
        return;
      }
      this.addWire(edge);
    });

    const keptBase = new Set(nextToBase.values());
    return [...baseToNow]
      .filter(([b]) => !keptBase.has(b) || replaced.has(b))
      .map(([, n]) => this.now.wires[n] as Cell | Joint);
  }

  private addWire(edge: DiagramEdge): void {
    this.changed = true;
    if (isJoint(edge)) {
      this.newJoints.push(edge);
      return;
    }
    const { value } = replaceLabel('', edge.label, true);
    const style = newEdgeStyle(edge.arrow);
    this.looseEdges.add(this.file.addEdge(value, style, edge.source, edge.target));
  }

  // @trace SPEC-PAT-023
  private updateJoint(joint: Joint, edge: DiagramEdge, before: DiagramEdge, name: string): void {
    if (edge.label !== before.label) this.labelJoint(joint, edge.label, name);
    if (samePair(edge, before)) return;
    if (edge.source === before.target && edge.target === before.source) {
      if (samePair(edge, joint.edge)) return;
      joint.swap();
      this.changed = true;
      return;
    }
    for (const end of ['source', 'target'] as const) {
      if (edge[end] === before[end] || joint[end] === edge[end]) continue;
      this.looseEdges.add(joint.connect(end, edge[end]));
      this.changed = true;
    }
  }

  // @trace SPEC-PAT-005
  private updateEdge(cell: Cell, edge: DiagramEdge, before: DiagramEdge, name: string): void {
    if (edge.label !== before.label) {
      this.setLabel(labelOf(this.file, cell), edge.label, name);
    }
    if (edge.arrow !== before.arrow && arrowOf(cell.style) !== edge.arrow) {
      cell.style = withArrow(cell.style, edge.arrow);
      this.changed = true;
    }
    for (const end of ['source', 'target'] as const) {
      if (edge[end] === before[end] || cell.ref(end) === edge[end]) continue;
      cell.setRef(end, edge[end]);
      cell.clearPoints();
      this.looseEdges.add(cell);
      this.changed = true;
    }
  }

  // @trace SPEC-PAT-006
  private removeStale(wires: (Cell | Joint)[]): void {
    const edges = wires.flatMap((w) => (w instanceof Joint ? w.cells : w));
    const nodes = [...this.baseNodes.keys()].filter(
      (id) => !this.nextNodes.has(id) && this.file.cells.get(id)?.isVertex,
    );
    if (!this.base) {
      const count = nodes.length + wires.length;
      if (count > 0) {
        this.warnings.push(t().keptUnknown(count));
      }
      return;
    }
    const stale = new Set(nodes);
    // つないでいた図形が消えると、接続も残せない
    for (const joint of this.joints.values()) {
      if (stale.has(joint.source) || stale.has(joint.target)) edges.push(...joint.cells);
    }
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
  // @trace SPEC-PAT-009
  private rescueChildren(group: Cell, stale: Set<string>): void {
    let home = this.file.cells.get(group.ref('parent') ?? '');
    while (home && stale.has(home.id)) home = this.file.cells.get(home.ref('parent') ?? '');
    const parent = home?.id ?? this.file.defaultLayer;
    const origin = home?.isVertex ? this.file.absolute(home) : { x: 0, y: 0 };
    const from = this.file.absolute(group);
    for (const child of this.file.children(group.id)) {
      if (stale.has(child.id)) continue;
      if (child.isVertex && (this.nowNodes.has(child.id) || this.joints.has(child.id))) {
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
