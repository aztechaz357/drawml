import { describe, expect, it } from 'vitest';
import { DrawioFile } from '../../src/core/drawio';
import { readDiagram } from '../../src/core/extract';
import { format } from '../../src/core/formatter';
import type { Diagram } from '../../src/core/model';
import { parse } from '../../src/core/parser';
import { patch } from '../../src/core/patch';
import { pull } from '../../src/core/pull';
import { mutate, random, shape } from '../random';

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
            const isCard = ['requirement', 'block', 'class', 'table'].includes(n.shape ?? '');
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
