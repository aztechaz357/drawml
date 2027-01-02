import { addBadge, badgesOf, isBadge } from './badge';
import { updateClass } from './classes';
import { withFill } from './color';
import { findColumn, followColumns } from './columns';
import { type Cell, DrawioFile, type Rect } from './drawio';
import { addEnd, alignEnds, labelsOf } from './ends';
import { readDiagram } from './extract';
import { hiddenByTree, isBox, setFolded, showTree } from './fold';
import { iconOf } from './icons';
import { addJoint, alignJoints, findJoints, Joint, writtenBalls } from './joint';
import { labelToText, replaceLabel } from './label';
import { defaultSize, fitTab, header, place, turnedSize } from './layout';
import { detachEnd, endIdOf, placeLoose } from './loose';
import { matchEdges, samePair, samePlace } from './match';
import { t } from './messages';
import {
  arrowText,
  COLUMN_OF,
  canonical,
  type Diagram,
  type DiagramEdge,
  type DiagramNode,
  drawnLabel,
  END_LABELS,
  ENDS,
  type End,
  endText,
  isJoint,
  isLoose,
  LOOSE,
  sameEnds,
} from './model';
import { pushDown } from './push';
import {
  arrowOf,
  asPackageGroup,
  colorsOf,
  DEFAULT_GROUP_STYLE,
  hasFlag,
  isDot,
  isPackage,
  lineOf,
  newEdgeStyle,
  newNodeStyle,
  shapeOf,
  styleValue,
  withArrow,
  withoutStyles,
  withShape,
  withStyles,
} from './style';
import {
  buildCard,
  type Card,
  fieldLabel,
  growPart,
  isCard,
  partsOf,
  writtenGroups,
} from './sysml';
import { keepBars, readColumns, rowIndex, updateTable } from './tables';
import { crossingEdges, drawnLines, reroute, wire } from './wiring';

export interface PatchResult {
  xml: string;
  changed: boolean;
  warnings: string[];
  /** 伸びたクラスや表に重なるため、下にずらした図形の数。 */
  pushed: number;
}

/**
 * テキストで変えたところだけを図に書き込む。
 *
 * base は前回反映したテキスト。base と next の違いを、人がテキストで変えたところとみなす。
 * base がなければ、図の今の内容を base とみなし、削除だけを止める。
 * isPushing なら、伸びたクラスや表に重なるようになった図形を下にずらす。
 */
// @trace SPEC-PAT-001 SPEC-PAT-002
export function patch(
  source: string,
  next: Diagram,
  base?: Diagram,
  isPushing = false,
): PatchResult {
  return new Patcher(source, next, source.trim() === '' ? undefined : base).run(isPushing);
}

class Patcher {
  private readonly file: DrawioFile;
  private readonly nowNodes: Map<string, DiagramNode>;
  private readonly baseNodes: Map<string, DiagramNode>;
  private readonly nextNodes: Map<string, DiagramNode>;
  private readonly now: ReturnType<typeof readDiagram>;
  /** まとめて書いている図形の部品と、その図形の id。 */
  private readonly owners: Map<string, string>;
  private readonly warnings: string[] = [];
  /** テキストにあるが、図に書かないと決めたノード。 */
  private readonly skipped = new Set<string>();
  private readonly pending = new Set<string>();
  private readonly freshGroups = new Set<string>();
  private readonly anchors = new Map<string, Rect>();
  /** 新しい線と、つなぎ替えた線。通り道をこれから決める。 */
  private readonly looseEdges = new Set<Cell>();
  /** 新しい、端のラベル。線の道筋が決まってから、置く側を決める。 */
  private readonly newEnds: Cell[] = [];
  /** 新しい、つながっていない端のある線。ほかのものの位置が決まってから、端を置く。 */
  private readonly newLoose: Cell[] = [];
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
    this.now = readDiagram(this.file, [], balls, writtenGroups(next));
    this.owners = partsOf(this.now.cards);
    const joints = findJoints(this.file).filter((j) => !balls.has(j.id));
    this.joints = new Map(joints.map((j) => [j.id, j]));
    const index = (d: Diagram) => new Map(d.nodes.map((n) => [n.id, n]));
    this.nowNodes = index(this.now.diagram);
    this.baseNodes = this.base ? index(this.base) : this.nowNodes;
    this.nextNodes = index(next);
  }

  run(isPushing: boolean): PatchResult {
    const drawn = drawnLines(this.file);
    const known = new Set(this.file.cells.values());
    const hidden = hiddenByTree(this.file);
    const nodes = this.parentsFirst();
    const opened = this.openBoxes(nodes);
    for (const node of nodes) this.create(node);
    for (const node of nodes) this.update(node);
    this.copyLooks();
    const staleEdges = this.updateEdges();
    this.removeStale(staleEdges);
    const old = isPushing && this.changed ? DrawioFile.parse(this.source) : undefined;
    const waiting = new Set([...this.pending, ...this.anchors.keys(), ...opened]);
    const pushed = old ? pushDown({ old, now: this.file, pending: waiting }) : 0;
    const links = this.next.edges.filter((e) => !isLoose(e));
    place(this.file, links, {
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
    if (old && pushed > 0) {
      const loose = [...this.looseEdges].map((edge) => edge.id);
      reroute(this.file, new Set([...crossingEdges(old), ...loose]));
    }
    wire(this.file, this.looseEdges);
    placeLoose(
      this.file,
      this.newLoose.filter((c) => this.file.cells.has(c.id)),
    );
    alignEnds(
      this.file,
      this.newEnds.filter((c) => this.file.cells.has(c.id)),
    );
    this.putGroupsUnderChildren();
    const folded = this.fold(nodes, opened);
    if (this.changed) showTree(this.file, hidden, folded, (cell) => !known.has(cell));
    return {
      xml: this.changed ? this.file.serialize() : this.source,
      changed: this.changed,
      warnings: this.warnings,
      pushed,
    };
  }

  /** 開くか畳むかを、テキストで変えたか。前回のテキストが分からなければ、開かない。 */
  private isToggled({ id, collapsed }: DiagramNode): boolean {
    const isFolded = this.baseNodes.get(id)?.collapsed;
    return collapsed !== isFolded && (this.base !== undefined || collapsed === true);
  }

  /**
   * 畳んだ枠のうち、開くものと、中身を変えるものを開いておく。中身を、開いたときの大きさに合わせて置くため。
   * 開いた図形の id を返す。
   */
  // @trace SPEC-PAT-048
  private openBoxes(nodes: DiagramNode[]): Set<string> {
    const opened = new Set<string>();
    const touched = new Set(
      nodes.flatMap(({ id, parent }) =>
        parent !== null && parent !== (this.baseNodes.get(id)?.parent ?? null) ? parent : [],
      ),
    );
    for (const node of nodes) {
      const cell = this.file.cells.get(node.id);
      if (!cell?.isVertex || !cell.isCollapsed || !isBox(this.file, cell)) continue;
      const before = this.baseNodes.get(node.id);
      const isOpening = this.isToggled(node) && !node.collapsed;
      const isRemade = before && (before.shape !== node.shape || before.group !== node.group);
      if (!isOpening && !isRemade && !touched.has(node.id)) continue;
      setFolded(this.file, cell, false);
      opened.add(node.id);
      if (isOpening) this.changed = true;
    }
    return opened;
  }

  /** 図形の位置が決まってから畳む。新しく畳んだ図形の id を返す。 */
  // @trace SPEC-PAT-048
  private fold(nodes: DiagramNode[], opened: Set<string>): Set<string> {
    const folded = new Set<string>();
    for (const node of nodes) {
      const cell = this.file.cells.get(node.id);
      if (!cell?.isVertex || this.skipped.has(node.id)) continue;
      const isKept = opened.has(node.id) && (node.collapsed === true || !this.isToggled(node));
      if (isKept) setFolded(this.file, cell, true);
      else if (this.isToggled(node) && cell.isCollapsed !== (node.collapsed === true)) {
        setFolded(this.file, cell, node.collapsed === true);
        if (node.collapsed) folded.add(node.id);
        this.changed = true;
      }
    }
    return folded;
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
    if (existing?.isVertex) {
      if (this.owners.has(existing.id)) this.skip(node.id, t().cardConflict(node.id));
      return;
    }
    if (existing) {
      this.skip(node.id, existing.isEdge ? t().idOfEdge(node.id) : t().idOfLayer(node.id));
      return;
    }
    if (this.base && this.baseNodes.has(node.id)) {
      this.skip(node.id, t().deletedInDiagram(node.id));
      return;
    }
    const style = node.group
      ? node.shape === 'package'
        ? asPackageGroup('')
        : DEFAULT_GROUP_STYLE
      : isCard(node.shape)
        ? ''
        : newNodeStyle(node.shape);
    const size = node.group ? { width: 200, height: 120 } : defaultSize(node);
    const { value } = replaceLabel('', node.label, true);
    const painted = withFill(style, node.fill);
    const cell = this.file.addVertex(node.id, value, painted, this.parentId(node), {
      x: 0,
      y: 0,
      ...size,
    });
    if (node.group) fitTab(this.file, cell, this.pending);
    if (isCard(node.shape)) buildCard(this.file, cell, node, this.nextNodes);
    if (node.shape === 'dfd.external') addBadge(this.file, cell, this.nextNodes);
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

    const card = this.now.cards.get(node.id);
    const isReshaped = node.shape !== undefined && node.shape !== before?.shape;
    if (isReshaped && node.shape !== 'dfd.external') this.dropBadges(cell);
    if (card || isCard(node.shape)) {
      const attached = this.attached(cell.id);
      this.updateCard(cell, card, node, before);
      this.reattach(attached, cell.id);
      this.paint(cell, node, before);
      if (node.parent !== (before?.parent ?? null)) this.move(cell, this.parentId(node));
      return;
    }
    if (node.label !== before?.label && this.setLabel(cell, node.label, `${node.id}`)) {
      fitTab(this.file, cell, this.pending);
    }
    this.updatePackage(cell, node, before);
    if (
      !node.group &&
      node.shape &&
      node.shape !== before?.shape &&
      (shapeOf(cell.style) ?? 'rect') !== node.shape
    ) {
      const old = shapeOf(cell.style);
      cell.style = withShape(cell.style, node.shape);
      const isResized = isDot(old) !== isDot(node.shape) || iconOf(old) || iconOf(node.shape);
      if (isResized) this.resize(cell, turnedSize(cell.style, defaultSize(node), node.shape));
      if (node.shape === 'dfd.external') addBadge(this.file, cell, this.nextNodes);
      this.changed = true;
    }
    if (
      node.group &&
      !before?.group &&
      !hasFlag(cell.style, 'swimlane') &&
      !isPackage(cell.style)
    ) {
      if (styleValue(cell.style, 'container') !== '1') {
        cell.style = `${cell.style.replace(/;?$/, ';')}container=1;collapsible=0;verticalAlign=top;`;
        this.changed = true;
      }
    }
    this.paint(cell, node, before);
    if (node.parent !== (before?.parent ?? null)) this.move(cell, this.parentId(node));
  }

  /** 外部実体でなくなる図形から、番号の欄を取る。テキストに図形として出ているものは残す。 */
  // @trace SPEC-PAT-051
  private dropBadges(cell: Cell): void {
    for (const badge of badgesOf(this.file, cell)) {
      if (this.nowNodes.has(badge.id)) continue;
      this.file.remove(badge);
      this.changed = true;
    }
  }

  /** 塗りを変える。前回のテキストが分からなければ、書いていない色は消さない。 */
  // @trace SPEC-PAT-050
  private paint(cell: Cell, node: DiagramNode, before: DiagramNode | undefined): void {
    const isChanged = node.fill !== before?.fill && (this.base !== undefined || node.fill);
    // 形を変えると塗りも変わることがあるので、書いてある色に合わせ直す
    if (!isChanged && !(node.fill && node.shape !== before?.shape)) return;
    const style = withFill(cell.style, node.fill);
    if (style === cell.style) return;
    cell.style = style;
    this.changed = true;
  }

  /** @like と書いた図形の、スタイルと大きさを見本に合わせる。見本も @like なら、そちらを先に済ませる。 */
  // @trace SPEC-PAT-046
  private copyLooks(): void {
    const done = new Set<string>();
    const copy = (node: DiagramNode) => {
      if (node.like === undefined || done.has(node.id)) return;
      done.add(node.id);
      const from = this.nextNodes.get(node.like);
      if (from) copy(from);
      if (!this.skipped.has(node.id)) this.copyLook(node, node.like);
    };
    this.next.nodes.forEach(copy);
  }

  private copyLook(node: DiagramNode, like: string): void {
    const isPlain = (id: string) =>
      this.file.cells.get(id)?.isVertex &&
      !this.file.children(id).some((c) => c.isVertex && !isBadge(this.file, c));
    if (this.skipped.has(like) || !isPlain(like) || !isPlain(node.id)) {
      this.warnings.push(t().sampleMissing(node.id, like));
      return;
    }
    const [cell, sample] = [node.id, like].map((id) => this.file.cells.get(id)) as [Cell, Cell];
    const { width, height } = sample.rect;
    // 畳んでいる図形は、Draw.io の ⊞ で開けるように残す
    const isFolded = cell.isCollapsed && !isBox(this.file, cell);
    const look = node.fill ? withFill(sample.style, node.fill) : sample.style;
    const style = isFolded ? withStyles(look, { treeFolding: '1' }) : look;
    const isSameSize = cell.rect.width === width && cell.rect.height === height;
    if (cell.style === style && isSameSize) return;
    if (cell.isHtml !== sample.isHtml) {
      // ラベルの書き方は、スタイルの html で決まる
      const text = labelToText(cell.label, cell.isHtml);
      cell.label = replaceLabel('', text, sample.isHtml).value;
    }
    const hasBadge = badgesOf(this.file, sample).length > 0;
    if (!hasBadge) this.dropBadges(cell);
    cell.style = style;
    if (hasBadge && badgesOf(this.file, cell).length === 0) {
      addBadge(this.file, cell, this.nextNodes);
    }
    if (!isSameSize) this.resize(cell, { width, height });
    this.changed = true;
  }

  /** 中に図形を入れたパッケージと、ほかの図形・グループとの間で変える。 */
  // @trace SPEC-PAT-043
  private updatePackage(cell: Cell, node: DiagramNode, before: DiagramNode | undefined): void {
    const isBecoming = node.group && (!before?.group || node.shape !== before.shape);
    const isContainer = styleValue(cell.style, 'container') === '1';
    if (isBecoming && (node.shape === 'package' || isPackage(cell.style))) {
      // 図ですでに中身を持つパッケージは、人が決めた見た目のままにする
      const isReady = isPackage(cell.style) && (isContainer || this.nowNodes.get(node.id)?.group);
      if (isReady) return;
      cell.style = asPackageGroup(cell.style);
      fitTab(this.file, cell, this.pending);
      this.changed = true;
    } else if (!node.group && before?.group && isPackage(cell.style) && isContainer) {
      cell.style = withoutStyles(cell.style, ['container', 'collapsible', 'recursiveResize']);
      this.changed = true;
    }
  }

  /** 部品につながっている線。 */
  private attached(id: string): Cell[] {
    const isPart = (end: string | null) => this.owners.get(end ?? '') === id;
    return [...this.file.cells.values()].filter(
      (c) => c.isEdge && (isPart(c.ref('source')) || isPart(c.ref('target'))),
    );
  }

  /** つながっていた表の列がなくなった線を、表そのものにつなぎ直す。 */
  // @trace SPEC-PAT-035
  private reattach(edges: Cell[], id: string): void {
    for (const edge of edges) {
      for (const end of ['source', 'target'] as const) {
        const part = edge.ref(end) ?? '';
        if (this.owners.get(part) === id && !this.file.cells.has(part)) edge.setRef(end, id);
      }
    }
  }

  /** 部品でできた図形を反映する。種類が変わらなければ、変えた欄だけを書き換える。 */
  // @trace SPEC-PAT-026
  private updateCard(
    cell: Cell,
    card: Card | undefined,
    node: DiagramNode,
    before: DiagramNode | undefined,
  ): void {
    if (card?.members && node.members && card.shape === node.shape) {
      const isSame = before?.members?.join('\n') === node.members.join('\n');
      const next = {
        label: node.label === before?.label ? undefined : node.label,
        members: isSame ? card.members : node.members,
      };
      const { parts, rows, members } = card;
      if (rows && this.base === undefined) next.members = keepBars(members, next.members);
      const setLabel = (part: Cell, text: string) => this.setLabel(part, text, node.id);
      const isMoved = rows
        ? updateTable(this.file, cell, { rows, members }, next, this.nextNodes, setLabel)
        : updateClass(this.file, cell, { parts, members }, next, this.nextNodes, setLabel);
      if (isMoved) this.changed = true;
      return;
    }
    if (card && card.shape === node.shape) {
      const set = (part: Cell, text: string) => {
        if (this.setLabel(part, text, node.id)) growPart(this.file, card, part);
      };
      if (node.label !== before?.label) set(card.name, node.label);
      for (const key of ['id', 'text'] as const) {
        const value = node.requirement?.[key];
        if (!card.fields || value === undefined || value === before?.requirement?.[key]) continue;
        set(card.fields[key], fieldLabel(key, value));
      }
      return;
    }
    if (!card && (this.file.children(cell.id).length > 0 || isCard(before?.shape))) {
      // 図で形が崩れている。作り直すと、図で足したものを消してしまう
      this.warnings.push(t().cardConflict(node.id));
      return;
    }
    for (const part of card?.rows ?? card?.parts ?? []) this.file.remove(part);
    if (isCard(node.shape)) buildCard(this.file, cell, node, this.nextNodes);
    else {
      cell.style = withStyles(newNodeStyle(node.shape), colorsOf(cell.style));
      this.setLabel(cell, node.label, node.id);
    }
    this.changed = true;
  }

  /** アイコンや開始点は大きさが決まっているので、中心を保って大きさを合わせる。 */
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

  /** 変えたかどうかを返す。 */
  private setLabel(cell: Cell, text: string, name: string): boolean {
    if (labelToText(cell.label, cell.isHtml) === text) return false;
    const { value, lostFormat } = replaceLabel(cell.label, text, cell.isHtml);
    cell.label = value;
    this.changed = true;
    if (lostFormat) {
      this.warnings.push(t().lostFormat(name));
    }
    return true;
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
    const old = this.base?.edges ?? now;
    const next = this.next.edges;
    const baseToNow = this.base ? matchEdges(old, now) : new Map(now.map((_, i) => [i, i]));
    // テキストで列の名前や順を変えていても、同じ行につながる線は変わっていないとみなす
    const base = old.map((edge) =>
      followColumns(
        edge,
        (id) => this.baseNodes.get(id)?.members,
        (id) => this.nextNodes.get(id)?.members,
      ),
    );
    const nextToBase = matchEdges(next, base, true);
    const usedNow = new Set(baseToNow.values());
    const restNow = now.map((e, i) => ({ e, i })).filter(({ i }) => !usedNow.has(i));

    const replaced = new Set<number>();

    next.forEach((edge, i) => {
      const name = arrowText(edge);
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
        ({ e }) =>
          samePlace(e, edge) &&
          drawnLabel(e) === drawnLabel(edge) &&
          isJoint(e) === isJoint(edge) &&
          sameEnds(e, edge),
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
    const { value } = replaceLabel('', drawnLabel(edge), true);
    const style = newEdgeStyle(edge.arrow);
    const [source, target] = ENDS.map((end) =>
      edge[end] === LOOSE ? undefined : this.cellAt(edge, end),
    );
    const cell = this.file.addEdge(value, style, source, target);
    if (isLoose(edge)) this.newLoose.push(cell);
    else this.looseEdges.add(cell);
    for (const end of END_LABELS) {
      if (edge[end]) this.newEnds.push(addEnd(this.file, cell, end, edge[end]));
    }
  }

  /** 端をつなぐもの。列を書いていれば、図の中のその行。 */
  // @trace SPEC-PAT-049
  private cellAt(edge: DiagramEdge, end: End): string {
    const [id, column] = [edge[end], edge[COLUMN_OF[end]]];
    const table = column === undefined ? undefined : this.columnsOf(id);
    return table?.rows[findColumn(table.members, column as string)]?.id ?? id;
  }

  private columnsOf(id: string) {
    const cell = this.file.cells.get(id);
    return cell && readColumns(cell, (c) => this.file.children(c.id));
  }

  /** 図で、もうそこにつながっているか。行の中の欄につながっていてもよい。 */
  private isAt(id: string, edge: DiagramEdge, end: End): boolean {
    const place = this.cellAt(edge, end);
    if (id === place) return true;
    const row = this.file.cells.get(place);
    return edge[end] !== place && row !== undefined && rowIndex(this.file, [row], id) === 0;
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

  // @trace SPEC-PAT-005 SPEC-PAT-036 SPEC-PAT-044
  private updateEdge(cell: Cell, edge: DiagramEdge, before: DiagramEdge, name: string): void {
    const labels = labelsOf(this.file, cell);
    if (drawnLabel(edge) !== drawnLabel(before)) {
      this.setLabel(labels.center, drawnLabel(edge), name);
    }
    for (const end of END_LABELS) {
      const [text, label] = [edge[end] ?? '', labels[end]];
      if (text === (before[end] ?? '')) continue;
      if (label && text !== '') this.setLabel(label, text, name);
      else if (label) this.file.remove(label);
      else if (text !== '') this.newEnds.push(addEnd(this.file, cell, end, text));
      this.changed = true;
    }
    if (edge.arrow !== before.arrow && arrowOf(cell.style) !== lineOf(edge.arrow)) {
      cell.style = withArrow(cell.style, edge.arrow);
      this.changed = true;
    }
    for (const end of ENDS) {
      if (endText(edge, end) === endText(before, end)) continue;
      if (this.isAt(endIdOf(this.file, cell, end), edge, end)) continue;
      // 前回のテキストが分からなければ、書いていない列は、消したのではなく前の版の書き方とみなす
      if (!this.base && edge[end] === before[end] && edge[COLUMN_OF[end]] === undefined) continue;
      this.changed = true;
      if (edge[end] === LOOSE) {
        detachEnd(this.file, cell, end);
        continue;
      }
      cell.setRef(end, this.cellAt(edge, end));
      cell.clearPoints();
      this.looseEdges.add(cell);
    }
  }

  // @trace SPEC-PAT-006
  private removeStale(wires: (Cell | Joint)[]): void {
    const edges = wires.flatMap((w) => (w instanceof Joint ? w.cells : w));
    const nodes = [...this.baseNodes.keys()].filter(
      (id) => !this.nextNodes.has(id) && this.file.cells.get(id)?.isVertex && !this.isPart(id),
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
    // 表の列につながっていた線も、表と一緒に消す
    const isGone = (end: string | null) =>
      stale.has(end ?? '') || stale.has(this.owners.get(end ?? '') ?? '');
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
      if (c.isEdge && (isGone(c.ref('source')) || isGone(c.ref('target')))) {
        this.file.remove(c);
      }
    }
  }

  /** テキストで 1 つにまとめて書いている図形の部品か。 */
  private isPart(id: string): boolean {
    if (this.owners.has(id)) return true;
    for (let at = this.file.cells.get(id); at; at = this.file.cells.get(at.ref('parent') ?? '')) {
      if (at.id !== id && isCard(this.nextNodes.get(at.id)?.shape)) return true;
    }
    return false;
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
