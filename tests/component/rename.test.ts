import { describe, expect, it } from 'vitest';
import { DrawioFile } from '../../src/core/drawio';
import { parse } from '../../src/core/parser';
import { patch } from '../../src/core/patch';
import { pull } from '../../src/core/pull';
import { mentions, mentionsAt } from '../../src/core/rename';

const TEXT = `client [Web]
group back [Backend] {
  api [API]
  db  [DB]
}
client -> api : HTTPS
api -> db
`;
const BASE = patch('', parse(TEXT).diagram).xml.replace(
  'id="db" value="DB" style="',
  '$&fillColor=#ff0000;',
);

/** 保存したときと同じ順に、取り込みと反映をする。 */
const save = (text: string, xml = BASE, base = TEXT) => {
  const pulled = pull(xml, text, base);
  const next = patch(pulled.xml, parse(pulled.text).diagram, parse(pulled.base).diagram);
  const { warnings } = next;
  return { text: pulled.text, xml: next.xml, warnings: [...pulled.conflicts, ...warnings] };
};
const rename = (xml: string, ...pairs: [string, string][]) =>
  pairs.reduce((x, [a, b]) => x.replaceAll(`="${a}"`, `="${b}"`), xml);

describe('id の書き換え', () => {
  // @verifies SPEC-PAT-022
  it('UT-REN-01 id を変えても、位置・見た目・つながる線が残る', () => {
    const text = TEXT.replace('db  [DB]', 'orders [DB]').replace('-> db', '-> orders');
    expect(save(text)).toEqual({ text, xml: rename(BASE, ['db', 'orders']), warnings: [] });
    // 形や矢印を同時に変えても、残りは保つ
    const more = save(
      text.replace('[DB]', '[DB] @cylinder').replace('api -> orders', 'api --> orders'),
    );
    const cell = DrawioFile.parse(more.xml).cells.get('orders');
    expect(cell?.rect).toEqual(DrawioFile.parse(BASE).cells.get('db')?.rect);
    expect(cell?.style).toMatch(/cylinder.*fillColor=#ff0000/);
  });

  // @verifies SPEC-PAT-022
  it('UT-REN-02 グループの id を変えても、中身ごと残る。中身と同時に変えてもよい', () => {
    const group = TEXT.replace('group back', 'group server');
    expect(save(group).xml).toBe(rename(BASE, ['back', 'server']));
    const both = group.replace('api [API]', 'gateway [API]').replaceAll(/\bapi\b/g, 'gateway');
    expect(save(both).xml).toBe(rename(BASE, ['back', 'server'], ['api', 'gateway']));
  });

  // @verifies SPEC-PAT-022
  it('UT-REN-03 同じラベルが複数あれば順に対応させ、数が合わなければ別のものとする', () => {
    const text = 'a [X]\nb [X]\nc [Y]\n';
    const xml = patch('', parse(text).diagram).xml;
    expect(save('p [X]\nq [X]\nc [Y]\n', xml, text).xml).toBe(rename(xml, ['a', 'p'], ['b', 'q']));
    const fewer = DrawioFile.parse(save('p [X]\nc [Y]\n', xml, text).xml);
    expect([...fewer.cells.keys()].sort()).toEqual(['0', '1', 'c', 'p']);
  });

  // @verifies SPEC-PAT-022
  it('UT-REN-10 ラベルがなければ、形も同じときだけ同じ図形とみなす', () => {
    const text = 'a [] @cylinder\nb [B]\n';
    const xml = patch('', parse(text).diagram).xml.replace('style="', '$&fillColor=#ff0000;');
    expect(save('p [] @cylinder\nb [B]\n', xml, text).xml).toBe(rename(xml, ['a', 'p']));
    const other = save('p [] @ellipse\nb [B]\n', xml, text).xml;
    expect(DrawioFile.parse(other).cells.has('a')).toBe(false);
    expect(DrawioFile.parse(other).cells.get('p')?.style).not.toContain('fillColor=#ff0000');
  });

  // @verifies SPEC-PAT-022
  it('UT-REN-04 ラベルか所属も変えたら、別のものとする', () => {
    for (const line of ['orders [Orders]\n}', '}\norders [DB]']) {
      const text = TEXT.replace('db  [DB]\n}', line).replace('-> db', '-> orders');
      const { cells } = DrawioFile.parse(save(text).xml);
      expect(cells.has('db')).toBe(false);
      expect(cells.get('orders')?.style).not.toContain('#ff0000');
    }
  });

  // @verifies SPEC-PAT-022
  it('UT-REN-05 同時に図で変えたラベルや、図で消したことも取り込む', () => {
    const text = TEXT.replace('db  [DB]', 'orders [DB]').replace('-> db', '-> orders');
    const labeled = save(text, BASE.replace('value="DB"', 'value="Aurora"'));
    expect(labeled.text).toBe(text.replace('[DB]', '[Aurora]'));
    expect(labeled.xml).toContain('id="orders" value="Aurora"');

    const file = DrawioFile.parse(BASE);
    for (const c of [...file.cells.values()]) {
      if (c.id === 'db' || c.ref('target') === 'db') file.remove(c);
    }
    const removed = save(text, file.serialize());
    expect(removed.text).not.toContain('orders');
    expect(removed.xml).not.toContain('orders');
  });

  // @verifies SPEC-PAT-022
  it('UT-REN-06 テキストが保存前なら、図の id を変えない', () => {
    const text = TEXT.replace('db  [DB]', 'orders [DB]').replace('-> db', '-> orders');
    expect(pull(BASE, text, TEXT, true).xml).toBe(BASE);
    const added = BASE.replace(
      '</root>',
      '<mxCell id="sXNEuXzzyyvOhFIzrWbD-20" value="DB" parent="1" vertex="1"><mxGeometry width="9" height="9" as="geometry"/></mxCell></root>',
    ).replace('value="DB"', 'value="Aurora"');
    const draft = pull(added, text, TEXT, true);
    const ids = [...draft.xml.matchAll(/<mxCell id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('db');
    expect(draft.text).toContain('orders [Aurora]');
    // 続けて保存すると、名前の変更として反映される
    const saved = save(draft.text, draft.xml, draft.base);
    expect(saved.warnings).toEqual([]);
    expect(saved.xml).toContain('id="orders" value="Aurora"');
    expect(saved.xml).not.toContain('id="db"');
  });

  // @verifies SPEC-PAT-022
  it('UT-REN-07 新しい id が図で使われていたら、id を重複させない', () => {
    const edge = [...DrawioFile.parse(BASE).cells.values()].find((c) => c.isEdge)?.id as string;
    const text = TEXT.replace('db  [DB]', `${edge} [DB]`).replace('-> db', `-> ${edge}`);
    const { xml, warnings } = save(text);
    expect(xml.split(`id="${edge}"`).length).toBe(2);
    expect(warnings.length).toBeGreaterThan(0);
  });

  // @verifies SPEC-VSC-011
  it('UT-REN-08 定義・矢印・グループの中の id を見つけ、ラベルとコメントは除く', () => {
    const text =
      '# a\na [a]\r\n  b[a @x] @rect\ngroup g [a] {\n  a\n}\na->b : a\ngroup group {\n}\n?? a';
    expect(mentions(text).map((m) => `${m.id}:${m.line}:${m.start}`)).toEqual([
      'a:1:0',
      'b:2:2',
      'g:3:6',
      'a:4:2',
      'a:6:0',
      'b:6:3',
      'group:7:6',
    ]);
  });

  // @verifies SPEC-VSC-015
  it('UT-REN-09 カーソルの id が書かれたところを、定義と参照を分けて、同じページから集める', () => {
    const text = `=== P
a [A]
b [B]
group g [G] {
  a
}
a -> b : a
# a
=== Q
a [別の A]
a -> 未定義`;
    const at = (line: number, column: number) =>
      mentionsAt(text, line, column).map(
        (m) => `${m.line}:${m.start}${m.isDefinition ? ' 定義' : ''}`,
      );
    const a = ['1:0 定義', '4:2', '6:0'];
    // 定義・グループの中・矢印の端のどれからでも同じ。id の直後にカーソルがあってもよい
    for (const [line, column] of [
      [1, 0],
      [1, 1],
      [4, 2],
      [6, 1],
    ] as const) {
      expect(at(line, column)).toEqual(a);
    }
    expect(at(6, 5)).toEqual(['2:0 定義', '6:5']);
    expect(at(3, 6)).toEqual(['3:6 定義']);
    expect(at(9, 0)).toEqual(['9:0 定義', '10:0']);
    expect(at(10, 6)).toEqual(['10:5']);
    // ラベル・コメント・見出し
    for (const [line, column] of [
      [1, 3],
      [6, 9],
      [7, 2],
      [0, 4],
      [99, 0],
    ] as const) {
      expect(at(line, column)).toEqual([]);
    }
  });
});
