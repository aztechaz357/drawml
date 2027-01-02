import { isPaintable } from '../src/core/color';
import { columnRefs, followColumns } from '../src/core/columns';
import {
  ARROWS,
  type Arrow,
  COLUMN_OF,
  canonical,
  type Diagram,
  type DiagramEdge,
  type DiagramNode,
  ENDS,
  type End,
  ER_ARROWS,
  endText,
  erOf,
  isJoint,
  isRelation,
  LOOSE,
} from '../src/core/model';

/** 種を決めた乱数（mulberry32）。失敗を同じ形で再現できる。 */
export function random(seed: number): (n: number) => number {
  let a = seed;
  return (n) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}

export function mutate(d: Diagram, rnd: (n: number) => number, serial: () => number): Diagram {
  const nodes = d.nodes.map((n) => ({ ...n }));
  let edges = d.edges.map((e) => ({ ...e }));
  const pick = <T>(list: T[]): T | undefined => list[rnd(list.length || 1)];
  const inside = (id: string, outer: string): boolean => {
    for (let at: string | null = id; at; at = nodes.find((n) => n.id === at)?.parent ?? null) {
      if (at === outer) return true;
    }
    return false;
  };
  /** 表なら、ときどき列につなぐ。 */
  const attach = (edge: DiagramEdge, end: End) => {
    delete edge[COLUMN_OF[end]];
    const at = nodes.find((n) => n.id === edge[end]);
    if (at?.shape !== 'table' || isJoint(edge) || !rnd(4)) return;
    const column = pick(columnRefs(at.members ?? []));
    if (column !== undefined) edge[COLUMN_OF[end]] = column;
  };
  for (let i = 0; i < 3; i++) {
    const node = pick(nodes);
    const group = pick(nodes.filter((n) => n.group));
    const parent = rnd(2) && group ? group.id : null;
    switch (rnd(11)) {
      case 0:
      case 1: {
        const id = `n${serial()}`;
        const made: DiagramNode = {
          id,
          label: rnd(4) ? `ラベル ${id}` : '',
          parent,
          group: rnd(3) === 0,
        };
        if (made.group && rnd(2)) made.shape = 'package';
        if (!made.group) {
          const shape = (
            [
              undefined,
              'cylinder',
              'requirement',
              'block',
              'class',
              'start',
              'package',
              'table',
              'dfd.external',
              'dfd.store',
              'triangle',
              'electrical.resistor_1',
              'electrical.nand',
            ] as const
          )[rnd(13)];
          if (shape) made.shape = shape;
          if (shape === 'requirement') made.requirement = { id, text: `本文 ${id}` };
          if (shape === 'class')
            made.members = [`+ a: ${id}`, '--', '+ b()', '+ c()'].slice(rnd(5));
          if (shape === 'table') {
            const wide = rnd(2) ? [`FK2 a${id} | int | 説明`] : [];
            made.members = [...wide, 'PK id', `FK1 ${id}: int`, 'id', '列 名'].slice(rnd(4));
          }
        }
        nodes.push(made);
        break;
      }
      case 2:
        if (node?.requirement && rnd(2)) {
          node.requirement = { ...node.requirement, text: `変更 "<${serial()}>"\n2 行目` };
        } else if (node?.members && rnd(4)) {
          const members = [...node.members];
          const at = rnd(members.length + 1);
          const moved = members.splice(at, rnd(2));
          if (rnd(2)) members.splice(rnd(members.length + 1), 0, ...moved);
          else if (rnd(3)) members.splice(at, 0, `# 行 <${serial()}>`);
          else if (node.shape === 'table') members.splice(at, 0, `c${serial()} | _ | a \\| b`);
          if (node.shape === 'table') {
            const [old, now] = [node.members, members.filter((m) => m !== '--')];
            const names = now.map((m) => m.replace(/^# /, 'FK '));
            edges = edges.map((e) =>
              followColumns(
                e,
                (id) => (id === node.id ? old : nodes.find((n) => n.id === id)?.members),
                (id) => (id === node.id ? names : nodes.find((n) => n.id === id)?.members),
              ),
            );
            node.members = names;
          } else node.members = members;
        } else if (node) node.label = `変更 <${serial()}>\n2 行目`;
        break;
      case 3:
        if (node && !(parent && inside(parent, node.id))) node.parent = parent;
        break;
      case 4: {
        const other = pick(nodes);
        const arrow = pick<Arrow>(rnd(4) ? [...ARROWS] : ER_ARROWS) ?? '->';
        if (node && other && node !== other) {
          const edge: DiagramEdge = {
            source: node.id,
            target: other.id,
            label: rnd(2) && !isRelation(arrow) ? `e${serial()}` : '',
            arrow,
          };
          for (const end of ENDS) attach(edge, end);
          edges.push(edge);
        }
        break;
      }
      case 5:
        if (node) {
          const gone = new Set([node.id]);
          for (const n of nodes) if (n.parent === node.id) n.parent = node.parent;
          nodes.splice(nodes.indexOf(node), 1);
          edges = edges.filter((e) => !gone.has(e.source) && !gone.has(e.target));
        }
        break;
      case 10:
        // 塗る、塗り替える、色を消す
        if (node && isPaintable(node.shape)) {
          const fill = pick(['red', 'blue', '#0f62fe', undefined]);
          if (fill) node.fill = fill;
          else delete node.fill;
        }
        break;
      case 9:
        // 折りたたむか開く
        if (node?.collapsed) delete node.collapsed;
        else if (node) node.collapsed = true;
        break;
      case 7:
        // つながっていない端のある線
        if (node) {
          const label = rnd(2) ? `e${serial()}` : '';
          const [source, target] = rnd(2) ? [node.id, LOOSE] : [LOOSE, rnd(3) ? node.id : LOOSE];
          edges.push({ source, target, label, arrow: rnd(2) ? '->' : '--' });
        }
        break;
      case 8: {
        // 端をつなぐか外す
        const edge = pick(edges.filter((e) => !isJoint(e)));
        const end = rnd(2) ? 'source' : 'target';
        const other = edge?.[end === 'source' ? 'target' : 'source'];
        if (edge && node && node.id !== other) {
          edge[end] = edge[end] === LOOSE ? node.id : LOOSE;
          attach(edge, end);
        }
        break;
      }
      default: {
        const edge = pick(edges);
        if (edge && isRelation(edge.arrow)) edge.arrow = rnd(2) ? '-verify->' : '-copy->';
        else if (edge && erOf(edge.arrow) && rnd(2)) edge.arrow = pick(ER_ARROWS) ?? '->';
        else if (edge) edge.label = `e${serial()}`;
      }
    }
  }
  return { nodes, edges };
}

export const shape = (d: Diagram) => ({
  nodes: d.nodes
    .map((n) =>
      JSON.stringify([
        n.id,
        n.label,
        n.parent,
        n.group,
        n.shape,
        n.requirement,
        n.members,
        n.fill,
        n.collapsed,
      ]),
    )
    .sort(),
  edges: d.edges
    .map(canonical)
    .map((e) => [endText(e, 'source'), e.arrow, endText(e, 'target'), e.label].join('|'))
    .sort(),
});
