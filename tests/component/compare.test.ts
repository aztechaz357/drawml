import { describe, expect, it } from 'vitest';
import { compareBook } from '../../src/core/compare';
import { format } from '../../src/core/formatter';
import { extractBook, patchBook, readBook } from '../../src/core/pages';
import { box, line, wrap } from '../fixtures';
import { mutate, random, shape } from '../random';

const draw = (text: string) => patchBook('', text).xml;
/** 行番号を付けた違い。図にだけあるものは「-」。 */
const compare = (source: string, text: string) =>
  compareBook(source, text).map((d) => `${d.line ?? '-'} ${d.message}`);

describe('図とテキストの比較', () => {
  // @verifies SPEC-CLI-008
  it('UT-DIF-01 図にした直後は、どの書き方でも違いがない', () => {
    for (const text of [
      '',
      'a [A]  @rect\nb [ B ] # x\n',
      'group g [G] {\n}\ngroup p [P] @package {\n  a [A]\n}\n',
      'c [C] @class {\n  +  x :  int\n  ---\n  y()\n}\nd [D] @class {\n}\n',
      't [T] @table {\n  PK id\n  FK  a_id\n}\nu [U] @table {\n  PK id\n}\nt 0..*--1 u\n',
      'r [R] @requirement {\n  id: 1\n  text: t\n}\nb [B]\nb --> r : <<satisfy>>\n',
      'a [A]\nb [B]\na -o)- b : x\nb " 1 " -> "2" a :  z \na -> a\n? -> a\n? -- ?\n',
      'a [x\\ny <b>z</b> & "q"]\nb [] @start\n',
      '=== 1\na [A]\n\n=== 2\n# memo\na [B]\n',
    ]) {
      expect(compare(draw(text), text), text).toEqual([]);
    }
  });

  // @verifies SPEC-CLI-008
  it('UT-DIF-02 どちらだけにあるかと、変わったところを、テキストの行と一緒に示す', () => {
    const figure = draw(
      'web [Web]\ndb [DB]\nold [Old]\ngroup g [G] {\n  in [In]\n}\nweb -> db : SQL\nold -> db\n',
    );
    const text =
      '# memo\nweb [Site]\ndb [DB] @cylinder\nnew [New]\ngroup g [G] {\n}\nin [In]\n\nweb --> db : SQL\nnew -> db\n';
    expect(compare(figure, text)).toEqual([
      '2 「web」のラベルが違います: テキスト「Site」、図「Web」',
      '3 「db」の形が違います: テキスト「@cylinder」、図「」',
      '4 テキストにだけあります: new [New]',
      '7 「in」の所属が違います: テキスト「」、図「g」',
      '9 「web --> db : SQL」の矢印の形が違います: テキスト「-->」、図「->」',
      '10 「new -> db」の元が違います: テキスト「new」、図「old」',
      '- 図にだけあります: old [Old]',
    ]);
  });

  // @verifies SPEC-CLI-008
  it('UT-DIF-03 要求の欄・クラスの行・表の列・端のラベルの違いも示す', () => {
    const write = (id: string, row: string, column: string, end: string) =>
      `r [R] @requirement {\n  id: ${id}\n  text: t\n}\nc [C] @class {\n  ${row}\n}\nt [T] @table {\n  ${column}\n}\nc "${end}" -> t\n`;
    const found = compare(draw(write('1', '+ a', 'PK id', '1')), write('2', '+ b', 'PK no', '*'));
    expect(found).toHaveLength(4);
    expect(found[0]).toMatch(/^1 「r」の要求の id/);
    expect(found[1]).toMatch(/^5 「c」の属性と操作.*\+ b.*\+ a/);
    expect(found[2]).toMatch(/^8 「t」の列/);
    expect(found[3]).toMatch(/^11 .*始点のラベル/);
  });

  // @verifies SPEC-CLI-008
  it('UT-DIF-04 位置と色は比べず、テキストに出せないものは違いとしない', () => {
    const figure = wrap(
      [
        box('a', 'A', [500, 300], 'rounded=0;fillColor=crimson;'),
        box('b', 'B', [0, 0], 'shape=mxgraph.electrical.resistor;'),
        line('e1', 'a', 'b', 'x'),
        line('e2', 'a', 'e1'),
      ].join('\n'),
    );
    expect(compare(figure, 'b [B]\na [A]\n\na -> b : x\n')).toEqual([]);
  });

  // @verifies SPEC-CLI-008
  it('UT-DIF-05 図の読みにくい id は、取り込んだときに付く id で示す', () => {
    const figure = wrap(box('sXNEuQ7bPq2LhK0aWzTd-1', 'Web Server'));
    expect(compare(figure, '')).toEqual(['- 図にだけあります: web_server [Web Server]']);
  });

  // @verifies SPEC-CLI-008
  it('UT-DIF-06 ページの過不足・名前・順番の違いを示し、中の違いにはページの名前を付ける', () => {
    const figure = draw('=== A\na [A]\n\n=== B\nb [B]\n\n=== C\nc [C]\n\n=== D\nd [D]\n');
    const text = '=== B\nb [X]\n\n=== A\na [A]\n\n=== C2\nc [C]\n\n=== E\ne [E]\n';
    expect(compare(figure, text)).toEqual([
      '2 B: 「b」のラベルが違います: テキスト「X」、図「B」',
      '7 ページの名前が違います: テキスト「C2」、図「C」',
      '10 テキストにだけあります: ページ「E」',
      '- 図にだけあります: ページ「D」',
      '- ページの順番が違います',
    ]);
    // 見出しのないテキストは、最初のページだけのもの
    expect(compare(figure, 'a [A]\n')).toEqual([]);
  });

  // @verifies SPEC-CLI-008
  it('UT-DIF-07 いろいろな図で、構造が同じときだけ違いがない', () => {
    let same = 0;
    for (let seed = 1; seed <= 120; seed++) {
      const rnd = random(seed);
      let count = 0;
      const serial = () => ++count;
      let base = { nodes: [], edges: [] } as Parameters<typeof mutate>[0];
      for (let i = 0; i < 6; i++) base = mutate(base, rnd, serial);
      const text = format(base);
      const figure = draw(text);
      expect(compare(figure, text), text).toEqual([]);
      const other = format(mutate(base, rnd, serial));
      const [read] = readBook(extractBook(figure).text);
      const isSame =
        JSON.stringify(shape(read?.diagram as typeof base)) ===
        JSON.stringify(shape(readBook(other)[0]?.diagram as typeof base));
      if (isSame) same++;
      expect(compare(figure, other).length === 0, `${text}\n---\n${other}`).toBe(isSame);
    }
    expect(same).toBeLessThan(60);
  });
});
