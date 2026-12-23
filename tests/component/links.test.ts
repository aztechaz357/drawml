import { describe, expect, it } from 'vitest';
import { cellsAt, findLinks, linesOf } from '../../src/core/links';
import { patchBook } from '../../src/core/pages';
import { box, line, wrap } from '../fixtures';

/** テキストから作った図との対応。 */
const linked = (text: string) => findLinks(patchBook('', text).xml, text);
/** その行を選んだときに、図で目立つもの。 */
const idsAt = (links: ReturnType<typeof findLinks>, first: number, last = first) =>
  cellsAt(links, [{ start: first, end: last }]).flatMap((p) => p.ids);

describe('テキストの行と図形の対応', () => {
  // @verifies SPEC-VSC-017
  it('UT-LNK-01 図形・グループ・矢印の行が、図の同じものに対応する', () => {
    const source = wrap(
      [
        box('g', 'G', [0, 0, 400, 300], 'swimlane;html=1;'),
        box('a', 'A', [20, 40], undefined, 'g'),
        box('b', 'B', [500, 40]),
        line('e1', 'a', 'b', '1 本目'),
        line('e2', 'a', 'b', '2 本目'),
      ].join('\n'),
    );
    const text = `# 説明
b [B]
group g [G] {
  a [A]
}

a -> b : 2 本目
a -> b : 1 本目`;
    const links = findLinks(source, text);
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((n) => idsAt(links, n))).toEqual([
      [],
      ['b'],
      ['g'],
      ['a'],
      ['g'],
      [],
      ['e2'],
      ['e1'],
    ]);
    // 範囲で選ぶと、その中のものがすべて、重ならずに出る
    expect(idsAt(links, 2, 6)).toEqual(['g', 'a', 'e2']);
    expect(linesOf(links, 0, ['e1', 'a'])).toEqual([
      { line: 3, lastLine: 3 },
      { line: 7, lastLine: 7 },
    ]);
    expect(linesOf(links, 0, ['g'])).toEqual([{ line: 2, lastLine: 2 }]);
    expect(linesOf(links, 0, ['ない'])).toEqual([]);
  });

  // @verifies SPEC-VSC-017
  it('UT-LNK-02 グループの中の id だけの行は、その図形に対応する。図からは定義の行に対応する', () => {
    const links = linked('a [A]\ngroup g [G] {\n  a\n}\n');
    expect(idsAt(links, 2)).toEqual(['a']);
    expect(linesOf(links, 0, ['a'])).toEqual([{ line: 0, lastLine: 0 }]);
  });

  // @verifies SPEC-VSC-017 SPEC-VSC-018
  it('UT-LNK-03 要求・クラス・インターフェースの接続は、どの部品を選んでも 1 つのまとまりとして対応する', () => {
    const text = `R1 [速い] @requirement {
  id: REQ-1
  text: 速いこと
}
Dog [Dog] @class {
  + name: String
}
a [A]
b [B]
a -(o- b : IFoo`;
    const links = linked(text);
    for (const n of [0, 1, 2, 3]) expect(idsAt(links, n)).toEqual(['R1']);
    for (const n of [4, 5, 6]) expect(idsAt(links, n)).toEqual(['Dog']);
    const cells = (n: number) => links.find((l) => l.line === n)?.cells ?? [];
    expect(cells(0).length).toBeGreaterThan(5);
    for (const id of cells(0)) expect(linesOf(links, 0, [id])).toEqual([{ line: 0, lastLine: 3 }]);
    for (const id of cells(4)) expect(linesOf(links, 0, [id])).toEqual([{ line: 4, lastLine: 6 }]);
    expect(idsAt(links, 9)).toHaveLength(3);
    for (const id of cells(9)) expect(linesOf(links, 0, [id])).toEqual([{ line: 9, lastLine: 9 }]);
  });

  // @verifies SPEC-VSC-018
  it('UT-LNK-04 線の上のラベルを選んでも、その矢印の行に対応する', () => {
    const label = box('t', '呼ぶ', [0, 0], 'edgeLabel;html=1;', 'e');
    const source = wrap([box('a', 'A'), box('b', 'B'), line('e', 'a', 'b'), label].join('\n'));
    const links = findLinks(source, 'a [A]\nb [B]\na -> b : 呼ぶ');
    expect(linesOf(links, 0, ['t'])).toEqual([{ line: 2, lastLine: 2 }]);
    expect(idsAt(links, 2)).toEqual(['e']);
  });

  // @verifies SPEC-VSC-017 SPEC-VSC-018
  it('UT-LNK-05 同じ id が別のページにあっても、同じページのものだけに対応する', () => {
    const text = '=== P1\na [One]\n\n=== P2\na [Two]\n';
    const { xml } = patchBook('', text);
    const links = findLinks(xml, text);
    expect(cellsAt(links, [{ start: 1, end: 1 }])).toEqual([{ page: 0, ids: ['a'] }]);
    expect(cellsAt(links, [{ start: 0, end: 5 }])).toEqual([
      { page: 0, ids: ['a'] },
      { page: 1, ids: ['a'] },
    ]);
    expect(linesOf(links, 1, ['a'])).toEqual([{ line: 4, lastLine: 4 }]);
    // テキストだけ並べ替えた後でも、名前で対応する
    const moved = findLinks(xml, '=== P2\na [Two]\n\n=== P1\na [One]\n');
    expect(linesOf(moved, 1, ['a'])).toEqual([{ line: 1, lastLine: 1 }]);
    // 見出しがなければ、最初のページだけ
    const first = findLinks(xml, 'a [One]');
    expect(linesOf(first, 0, ['a'])).toEqual([{ line: 0, lastLine: 0 }]);
    expect(linesOf(first, 1, ['a'])).toEqual([]);
  });

  // @verifies SPEC-VSC-017
  it('UT-LNK-06 書きかけや書き間違いがあっても、図にあるものは対応する', () => {
    const { xml } = patchBook('', 'a [A]\nb [B]\na -> b');
    const links = findLinks(xml, 'a [A]\n???\nnew [まだ図にない]\nb [B 変えた]\na -> \na -> b');
    expect([0, 1, 2, 3, 4].map((n) => idsAt(links, n))).toEqual([['a'], [], [], ['b'], []]);
    expect(idsAt(links, 5)).toHaveLength(1);
    expect(findLinks('', 'a [A]')).toEqual([]);
  });
});
