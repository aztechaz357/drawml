import { describe, expect, it } from 'vitest';
import { format } from '../../src/core/formatter';
import type { Diagram } from '../../src/core/model';
import { checkBook, extractBook, patchBook, pullBook, readBook } from '../../src/core/pages';
import { mutate, random, shape } from '../random';

describe('ページのある図で、編集と保存を繰り返す', { timeout: 30_000 }, () => {
  // @verifies SPEC-PUL-010 SPEC-PAT-028
  it('AT-03 ページを足し引きしながら両方を変えても、同じ構造になり、続けて行っても変わらない', () => {
    type Page = { name: string; diagram: Diagram };
    const write = (pages: Page[]) =>
      pages.map((p) => `=== ${p.name}\n${format(p.diagram)}`).join('\n');
    const read = (text: string): Page[] =>
      readBook(text).map(({ name, diagram }) => ({ name: name ?? '', diagram }));
    const change = (text: string, rnd: (n: number) => number, serial: () => number) => {
      const pages = read(text).map((p) => ({ ...p, diagram: mutate(p.diagram, rnd, serial) }));
      if (pages.length < 4 && rnd(3) === 0) {
        const diagram = mutate({ nodes: [], edges: [] }, rnd, serial);
        pages.splice(rnd(pages.length + 1), 0, { name: `P${serial()}`, diagram });
      }
      if (pages.length > 1 && rnd(4) === 0) pages.splice(rnd(pages.length), 1);
      if (rnd(3) === 0) pages.push(...pages.splice(0, rnd(pages.length)));
      const page = pages[rnd(pages.length)];
      if (page && rnd(4) === 0) page.name = `名前 ${serial()}`;
      return write(pages);
    };
    const ordered = (text: string) =>
      read(text)
        // 1 ページだけの図は、見出しなしで取り出す
        .map((p, _, all) => JSON.stringify([all.length > 1 ? p.name : '', shape(p.diagram)]));
    for (let seed = 1; seed <= 30; seed++) {
      const rnd = random(seed);
      let count = 0;
      const serial = () => ++count;
      let base = '=== P\na [A]\n';
      let xml = patchBook('', base).xml;
      for (let step = 0; step < 6; step++) {
        const where = `seed ${seed} step ${step}`;
        const figure = patchBook(xml, change(base, rnd, serial), base).xml;
        const text = step % 2 ? base : change(base, rnd, serial);
        const pulled = pullBook(figure, text, base);
        expect(checkBook(pulled.text), where).toEqual([]);
        const r = patchBook(pulled.xml, pulled.text, pulled.base);
        expect(r.warnings, where).toEqual([]);
        expect(ordered(extractBook(r.xml).text), where).toEqual(ordered(pulled.text));
        const again = pullBook(r.xml, pulled.text, pulled.text);
        expect(again.text, where).toBe(pulled.text);
        expect(patchBook(again.xml, again.text, again.base).xml, where).toBe(r.xml);
        xml = r.xml;
        base = pulled.text;
      }
    }
  });
});
