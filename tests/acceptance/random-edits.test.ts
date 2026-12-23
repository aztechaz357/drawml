import { describe, expect, it } from 'vitest';
import { DrawioFile } from '../../src/core/drawio';
import { readDiagram } from '../../src/core/extract';
import { format } from '../../src/core/formatter';
import {
  ARROWS,
  canonical,
  type Diagram,
  type DiagramNode,
  isRelation,
} from '../../src/core/model';
import { parse } from '../../src/core/parser';
import { patch } from '../../src/core/patch';
import { pull } from '../../src/core/pull';

/** 種を決めた乱数（mulberry32）。失敗を同じ形で再現できる。 */
function random(seed: number): (n: number) => number {
  let a = seed;
  return (n) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}

function mutate(d: Diagram, rnd: (n: number) => number, serial: () => number): Diagram {
  const nodes = d.nodes.map((n) => ({ ...n }));
  let edges = d.edges.map((e) => ({ ...e }));
  const pick = <T>(list: T[]): T | undefined => list[rnd(list.length || 1)];
  const inside = (id: string, outer: string): boolean => {
    for (let at: string | null = id; at; at = nodes.find((n) => n.id === at)?.parent ?? null) {
      if (at === outer) return true;
    }
    return false;
  };
  for (let i = 0; i < 3; i++) {
    const node = pick(nodes);
    const group = pick(nodes.filter((n) => n.group));
    const parent = rnd(2) && group ? group.id : null;
    switch (rnd(7)) {
      case 0:
      case 1: {
        const id = `n${serial()}`;
        const made: DiagramNode = { id, label: `ラベル ${id}`, parent, group: rnd(3) === 0 };
        if (!made.group) {
          const shape = ([undefined, 'cylinder', 'requirement', 'block'] as const)[rnd(4)];
          if (shape) made.shape = shape;
          if (shape === 'requirement') made.requirement = { id, text: `本文 ${id}` };
        }
        nodes.push(made);
        break;
      }
      case 2:
        if (node?.requirement && rnd(2)) {
          node.requirement = { ...node.requirement, text: `変更 "<${serial()}>"\n2 行目` };
        } else if (node) node.label = `変更 <${serial()}>\n2 行目`;
        break;
      case 3:
        if (node && !(parent && inside(parent, node.id))) node.parent = parent;
        break;
      case 4: {
        const other = pick(nodes);
        const arrow = ARROWS[rnd(ARROWS.length)] ?? '->';
        if (node && other && node !== other) {
          edges.push({
            source: node.id,
            target: other.id,
            label: rnd(2) && !isRelation(arrow) ? `e${serial()}` : '',
            arrow,
          });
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
      default: {
        const edge = pick(edges);
        if (edge && isRelation(edge.arrow)) edge.arrow = rnd(2) ? '-verify->' : '-copy->';
        else if (edge) edge.label = `e${serial()}`;
      }
    }
  }
  return { nodes, edges };
}

const shape = (d: Diagram) => ({
  nodes: d.nodes
    .map((n) => JSON.stringify([n.id, n.label, n.parent, n.group, n.shape, n.requirement]))
    .sort(),
  edges: d.edges
    .map(canonical)
    .map((e) => [e.source, e.arrow, e.target, e.label].join('|'))
    .sort(),
});

// 多くの組み合わせを試すので、遅い CI でも時間切れにしない
describe('編集と保存を繰り返す', { timeout: 30_000 }, () => {
  // @verifies SPEC-PAT-001
  it('AT-01 保存のたびに、図の構造がテキストと同じになり、触っていないものは動かない', () => {
    for (let seed = 1; seed <= 150; seed++) {
      const rnd = random(seed);
      let count = 0;
      const serial = () => ++count;
      let xml = '';
      let base: Diagram | undefined;
      let text: Diagram = { nodes: [], edges: [] };
      for (let step = 0; step < 8; step++) {
        const before = xml;
        text = parse(format(mutate(text, rnd, serial))).diagram;
        const r = patch(xml, text, base);
        xml = r.xml;
        const where = `seed ${seed} step ${step}`;
        expect(r.warnings, where).toEqual([]);
        const file = DrawioFile.parse(xml);
        expect(shape(readDiagram(file).diagram), where).toEqual(shape(text));
        for (const cell of file.cells.values()) {
          for (const ref of ['parent', 'source', 'target'] as const) {
            const id = cell.ref(ref);
            if (id !== null) expect(file.cells.has(id), `${where} ${cell.id}.${ref}`).toBe(true);
          }
        }
        if (base && before) {
          const old = DrawioFile.parse(before);
          for (const n of text.nodes) {
            const was = base.nodes.find((b) => b.id === n.id);
            const [a, b] = [old.cells.get(n.id), file.cells.get(n.id)];
            if (!a || !b || !was || was.parent !== n.parent || n.group) continue;
            // 要求などは、書き換えた行が増えると高くなる
            const isCard = n.shape === 'requirement' || n.shape === 'block';
            const height = isCard ? b.rect.height : a.rect.height;
            expect(b.rect, `${where} ${n.id}`).toEqual({ ...a.rect, height });
          }
        }
        expect(patch(xml, text, text).xml, where).toBe(xml);
        base = text;
      }
    }
  });

  // @verifies SPEC-PUL-007
  it('AT-02 図とテキストを別々に変えても、取り込んで反映すると同じ構造になる', () => {
    for (let seed = 1; seed <= 150; seed++) {
      const rnd = random(seed);
      let count = 0;
      const serial = () => ++count;
      let base = '';
      let xml = patch('', { nodes: [], edges: [] }).xml;
      for (let step = 0; step < 8; step++) {
        const where = `seed ${seed} step ${step}`;
        const before = parse(base).diagram;
        const figure = patch(xml, mutate(before, rnd, serial), before).xml;
        // 奇数回は、テキストを変えずに図だけを変える
        const both = step % 2 === 0;
        const edited = both ? format(mutate(before, rnd, serial)) : base;
        const text = `# メモ ${step}\n${edited}`;

        const pulled = pull(figure, text, base);
        const merged = parse(pulled.text);
        expect(merged.errors, where).toEqual([]);
        expect(pulled.text, where).toContain(`# メモ ${step}`);
        if (!both) {
          expect(pulled.conflicts, where).toEqual([]);
          expect(shape(merged.diagram), where).toEqual(shape(parse(pulled.base).diagram));
        }
        const r = patch(pulled.xml, merged.diagram, parse(pulled.base).diagram);
        expect(r.warnings, where).toEqual([]);
        const again = pull(r.xml, pulled.text, pulled.text);
        expect(again.text, where).toBe(pulled.text);
        expect(shape(parse(again.base).diagram), where).toEqual(shape(merged.diagram));
        xml = r.xml;
        base = pulled.text.replace(/^# メモ.*\n/gm, '');
      }
    }
  });
});
