import { describe, expect, it } from 'vitest';
import { type SymbolItem, symbols } from '../../src/core/symbols';

/** 字下げで入れ子を表した、アウトラインの見た目。 */
const show = (items: SymbolItem[], depth = 0): string[] =>
  items.flatMap((i) => [
    `${'  '.repeat(depth)}${i.kind} ${i.name}${i.id === undefined ? '' : ` (${i.id})`}`,
    ...show(i.children, depth + 1),
  ]);

const TEXT = `# メモ
=== 全体構成
user [利用者] @actor
group cloud [AWS] {
  web [Web\\nサーバー]
  group inner {
    db [DB] @cylinder
  }
  user
}
user -> web : [見る]

=== 要求
r [速さ] @requirement {
  id: REQ-001
  text: 1 秒以内 [目標]
}
t [試験] @testCase
`;

describe('アウトライン', () => {
  // @verifies SPEC-VSC-014
  it('UT-SYM-01 ページ・グループ・図形を、書いた通りの入れ子で、ラベルと id を付けて出す', () => {
    expect(show(symbols(TEXT))).toEqual([
      'page 全体構成',
      '  node 利用者 (user)',
      '  group AWS (cloud)',
      '    node Web サーバー (web)',
      '    group inner (inner)',
      '      node DB (db)',
      'page 要求',
      '  node 速さ (r)',
      '  node 試験 (t)',
    ]);
    expect(show(symbols('a [A]\r\ngroup g [G] {\r\n  b []\r\n}\r\n'))).toEqual([
      'node A (a)',
      'group G (g)',
      '  node b (b)',
    ]);
    expect(symbols('')).toEqual([]);
    expect(show(symbols('===\na [A]'))).toEqual(['page ===', '  node A (a)']);
  });

  // @verifies SPEC-VSC-014
  it('UT-SYM-02 選ぶと定義した行の id に移り、範囲は閉じるところまで続く', () => {
    const lines = TEXT.split('\n');
    const check = (items: SymbolItem[]) => {
      for (const i of items) {
        const written = lines[i.line]?.slice(i.start, i.end);
        expect(written).toBe(i.id ?? `=== ${i.name}`);
        for (const c of i.children) {
          expect(c.line).toBeGreaterThan(i.line);
          expect(c.lastLine).toBeLessThanOrEqual(i.lastLine);
        }
        check(i.children);
      }
    };
    const pages = symbols(TEXT);
    check(pages);
    expect(pages.map((p) => [p.line, p.lastLine])).toEqual([
      [1, 11],
      [12, 18],
    ]);
    const [, cloud] = pages[0]?.children ?? [];
    expect([cloud?.line, cloud?.lastLine]).toEqual([3, 9]);
    const [requirement] = pages[1]?.children ?? [];
    expect([requirement?.line, requirement?.lastLine]).toEqual([13, 16]);
    // id と同じ文字が前にあっても、id の位置を指す
    expect(symbols('  group group [G] {\n}')[0]).toMatchObject({ start: 8, end: 13 });
  });

  // @verifies SPEC-VSC-014
  it('UT-SYM-03 書き間違いがあっても、読めた部分は出す', () => {
    const text = `a [A] @nothing
読めない行 !!
}
group g [G] {
  b [B]
  r [R] @requirement {
    id: 1
  c [C]
a -> どこにもない
=== 次
d [D]`;
    expect(show(symbols(text))).toEqual(['page 次', '  node D (d)']);
    expect(show(symbols(`=== 前\n${text}`))).toEqual([
      'page 前',
      '  node A (a)',
      '  group G (g)',
      '    node B (b)',
      '    node R (r)',
      '    node C (c)',
      'page 次',
      '  node D (d)',
    ]);
  });
});
