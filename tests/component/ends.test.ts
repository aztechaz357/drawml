import { describe, expect, it } from 'vitest';
import { completeId } from '../../src/core/complete';
import { DrawioFile } from '../../src/core/drawio';
import { extract } from '../../src/core/extract';
import { format } from '../../src/core/formatter';
import { t } from '../../src/core/messages';
import { parse } from '../../src/core/parser';
import { patch } from '../../src/core/patch';
import { pull } from '../../src/core/pull';
import { mentionsAt } from '../../src/core/rename';
import { box, line, wrap } from '../fixtures';

const diagram = (text: string) => {
  const result = parse(text);
  expect(result.errors, text).toEqual([]);
  return result.diagram;
};
const label = (id: string, text: string, at: number, style = 'edgeLabel;html=1;align=left;') =>
  `        <mxCell id="${id}" value="${text}" style="${style}" parent="e1" vertex="1" connectable="0">
          <mxGeometry x="${at}" y="3" relative="1" as="geometry"><mxPoint x="5" y="-7" as="offset" /></mxGeometry>
        </mxCell>`;
const figure = (labels: string[], center = '') =>
  wrap(
    [box('a', 'A'), box('b', 'B', [300, 0]), line('e1', 'a', 'b', center), ...labels].join('\n'),
  );
const HEAD = 'a [A]\nb [B]\n\n';
const edgeOf = (xml: string) => extract(xml).text.trimEnd().split('\n').at(-1);
const save = (xml: string, next: string, base: string) => {
  const pulled = pull(xml, next, base);
  const patched = patch(pulled.xml, diagram(pulled.text), diagram(pulled.base));
  return {
    text: pulled.text,
    xml: patched.xml,
    warnings: [...pulled.conflicts, ...patched.warnings],
  };
};

describe('矢印の端のラベル', () => {
  // @verifies SPEC-DSL-018
  it('UT-END-01 矢印の両側に、引用符で囲んで書く', () => {
    const text = `${HEAD}a "1" --> "0..*" b : 注文する\n`;
    expect(diagram(text).edges).toEqual([
      {
        source: 'a',
        target: 'b',
        arrow: '-->',
        label: '注文する',
        sourceLabel: '1',
        targetLabel: '0..*',
      },
    ]);
    expect(format(diagram(text))).toBe(text);
    const tricky = `${HEAD}a "say \\"hi\\"\\n\\\\n" 1--0..* b\n`;
    expect(diagram(tricky).edges[0]?.sourceLabel).toBe('say "hi"\n\\n');
    expect(format(diagram(tricky))).toBe(tricky);
    // 空白がなくても、空でもよい
    expect(diagram(`${HEAD}a"x"->"y"b\n`).edges[0]).toMatchObject({
      sourceLabel: 'x',
      targetLabel: 'y',
    });
    expect(diagram(`${HEAD}a "" -> " " b\n`).edges).toEqual([
      { source: 'a', target: 'b', arrow: '->', label: '' },
    ]);
  });

  // @verifies SPEC-DSL-018
  it('UT-END-02 接続には付けられず、書き間違いの場所を示す', () => {
    const line = 'a "x" -(o- b';
    expect(parse(`${HEAD}${line}\n`).errors).toEqual([
      { line: 4, start: 2, end: 5, message: t().jointEndLabel },
    ]);
    const near = parse(`${HEAD}a "x" -inherits-> "y" b\n`).errors[0];
    expect(near).toMatchObject({ start: 6, fix: '-inherit->' });
    expect(parse(`${HEAD}a "x -> b\n`).errors).toHaveLength(1);
  });

  // @verifies SPEC-DSL-018
  it('UT-END-03 端のラベルがあっても、id の補完と名前の変更ができる', () => {
    const text = `${HEAD}a "b" -> "a" b\n`;
    expect(completeId(text, 3, 13)).toMatchObject({ start: 13, end: 14 });
    expect(completeId(text, 3, 11)).toBeUndefined();
    expect(mentionsAt(text, 1, 0).map((m) => [m.line, m.start])).toEqual([
      [1, 0],
      [3, 13],
    ]);
  });

  // @verifies SPEC-EXT-017
  it('UT-END-04 図の端のラベルを読む。中央のラベルとは別に出す', () => {
    const both = figure([label('s', '1', -1), label('t', '&lt;b&gt;0..*&lt;/b&gt;', 0.8)], '注文');
    expect(edgeOf(both)).toBe('a "1" -> "0..*" b : 注文');
    expect(extract(both).hidden).toBe(0);
    const three = figure([label('s', '1', -1), label('m', '中', 0.1), label('t', '2', 1)]);
    expect(edgeOf(three)).toBe('a "1" -> "2" b : 中');
    expect(edgeOf(figure([label('s', '1', -1)]))).toBe('a "1" -> b');
  });

  // @verifies SPEC-EXT-017
  it('UT-END-05 書ききれないラベルは、数で知らせて図に残す', () => {
    const xml = figure([label('r', '役割', -0.9), label('s', '1', -1), label('m', '中', 0)], '主');
    expect(edgeOf(xml)).toBe('a "1" -> b : 主');
    expect(extract(xml).hidden).toBe(2);
    const { text } = extract(xml);
    const r = save(xml, text.replace('"1"', '"2"').replace('主', '副'), text);
    const { cells } = DrawioFile.parse(r.xml);
    expect(['r', 's', 'm', 'e1'].map((id) => cells.get(id)?.label)).toEqual([
      '役割',
      '2',
      '中',
      '副',
    ]);
  });

  // @verifies SPEC-PAT-036
  it('UT-END-06 端のラベルを変えても、位置と見た目、中央のラベルは変わらない', () => {
    const xml = figure([label('s', '&lt;b&gt;1&lt;/b&gt;', -0.7), label('t', '2', 1)], '中央');
    const { text } = extract(xml);
    expect(save(xml, text, text).xml).toBe(xml);
    const r = save(xml, text.replace('"1"', '"9"'), text);
    expect(r.xml).toBe(xml.replace('&gt;1&lt;', '&gt;9&lt;'));
    expect(r.warnings).toEqual([]);
    const gone = save(xml, text.replace(' "1"', ''), text);
    expect(edgeOf(gone.xml)).toBe('a -> "2" b : 中央');
    expect(DrawioFile.parse(gone.xml).cells.has('s')).toBe(false);
  });

  // @verifies SPEC-PAT-036
  it('UT-END-07 足したラベルは、端の図形に重ならない側に置く', () => {
    const at = (x: number, y: number) =>
      wrap([box('a', 'A', [400, 400]), box('b', 'B', [x, y])].join('\n'));
    const styles = (xml: string) => {
      const base = 'a [A]\nb [B]\n';
      const next = patch(xml, diagram(`${base}\na "s" -> "t" b\n`), diagram(base)).xml;
      const file = DrawioFile.parse(next);
      const labels = [...file.cells.values()].filter((c) => file.isOnEdge(c));
      expect(labels.map((c) => c.rect.x)).toEqual([-1, 1]);
      return labels.map((c) => /align=(\w+);verticalAlign=(\w+)/.exec(c.style)?.slice(1).join(' '));
    };
    expect(styles(at(800, 400))).toEqual(['left bottom', 'right bottom']);
    expect(styles(at(0, 400))).toEqual(['right bottom', 'left bottom']);
    expect(styles(at(400, 800))).toEqual(['left top', 'left bottom']);
    expect(styles(at(400, 0))).toEqual(['left bottom', 'left top']);
  });

  // @verifies SPEC-PUL-016
  it('UT-END-08 図で変えた端のラベルを、書いた体裁を残して取り込む', () => {
    const base = `${HEAD}a "1" -> b : x\n`;
    const text = `a [A]\nb [B]\n\n# メモ\na   "1"->b  : x\n`;
    const pulled = (labels: string[]) => pull(figure(labels, 'x'), text, base).text.split('\n')[4];
    expect(pulled([label('s', '2', -1)])).toBe('a   "2"->b  : x');
    expect(pulled([])).toBe('a   ->b  : x');
    expect(
      pulled(
        [label('s', '1', -1), label('t', 'say "', 1)].map((l) => l.replace('say "', 'say &quot;')),
      ),
    ).toBe('a   "1"-> "say \\"" b  : x');
    expect(pull(figure([label('s', '1', -1)], ''), `${HEAD}a->b\n`, `${HEAD}a -> b\n`).text).toBe(
      `${HEAD}a "1" ->b\n`,
    );
  });

  // @verifies SPEC-PUL-016
  it('UT-END-09 両側で別の端を変えたら両方を残し、同じ端ならテキストを使って知らせる', () => {
    const base = `${HEAD}a "1" -> "2" b\n`;
    const xml = figure([label('s', '1', -1), label('t', '3', 1)]);
    expect(save(xml, base.replace('"1"', '"0"'), base).text).toBe(`${HEAD}a "0" -> "3" b\n`);
    const clash = save(xml, base.replace('"2"', '"4"'), base);
    expect(clash.text).toBe(`${HEAD}a "1" -> "4" b\n`);
    expect(clash.warnings).toEqual([t().bothChanged('a -> b', 'targetLabel')]);
    expect(edgeOf(clash.xml)).toBe('a "1" -> "4" b');
  });

  // @verifies SPEC-PUL-016
  it('UT-END-10 前の版のテキストを保存しても、図のラベルは消えない', () => {
    // 端のラベルを出していなかった行
    const two = figure([label('s', '1', -1), label('t', '2', 1)], '中央');
    const old = `${HEAD}a -> b : 中央\n`;
    const r = save(two, old, old);
    expect(r).toEqual({ text: `${HEAD}a "1" -> "2" b : 中央\n`, xml: two, warnings: [] });
    // 端に 1 つだけあるラベルを、中央に書いていた行
    const one = figure([label('t', '2', 1)]);
    const center = `${HEAD}a -> b : 2\n`;
    expect(save(one, center, center)).toEqual({
      text: `${HEAD}a -> "2" b\n`,
      xml: one,
      warnings: [],
    });
    const edited = save(one, center.replace('2', '5'), center);
    expect(edited.text).toBe(`${HEAD}a -> "5" b\n`);
    expect(edited.warnings).toEqual([]);
    expect(edited.xml).toBe(one.replace('value="2"', 'value="5"'));
  });

  // @verifies SPEC-PAT-036 SPEC-PUL-016
  it('UT-END-11 同じ 2 つを結ぶ矢印が並んでいても、端のラベルで見分ける', () => {
    const base = `${HEAD}a "1" -> b\na "2" -> b\n`;
    const xml = patch('', diagram(base)).xml;
    expect(extract(xml).text).toBe(base);
    const next = `${HEAD}a "2" -> b\n`;
    const r = save(xml, next, base);
    expect(extract(r.xml).text).toBe(next);
    expect(DrawioFile.parse(r.xml).cells.size).toBe(DrawioFile.parse(xml).cells.size - 2);
  });
});
