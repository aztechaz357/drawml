import { describe, expect, it } from 'vitest';
import { checkBook } from '../../src/core/sections';
import { findRequirement, traceHtml, traceMarkdown, traceRequirements } from '../../src/core/trace';

const req = (id: string, number: string, name = id) =>
  `${id} [${name}] @requirement {\n  id: ${number}\n  text: x\n}\n`;
const NODES = `${req('R1', 'REQ-001', '回転数を保つ')}${req('R2', 'REQ-002', '過熱を検出する')}
T1 [回転数試験] @testCase
T2 [負荷試験] @testCase
Motor [Motor] @block
`;
/** 要求番号ごとの、satisfy と verify の相手の id。 */
const table = (text: string) => {
  expect(checkBook(text)).toEqual([]);
  return traceRequirements(text).map((r) => [
    r.number,
    r.satisfy.map((p) => p.id).join(),
    r.verify.map((p) => p.id).join(),
  ]);
};

describe('要求の一覧', () => {
  // @verifies SPEC-VSC-025
  it('UT-TRC-01 要求ごとに satisfy と verify の相手を集め、相手のない要求も残す', () => {
    const text = `${NODES}Motor -satisfy-> R1\nT2 -verify-> R1\nT1 -verify-> R1\n`;
    expect(table(text)).toEqual([
      ['REQ-001', 'Motor', 'T2,T1'],
      ['REQ-002', '', ''],
    ]);
    expect(traceRequirements(text)[0]).toMatchObject({
      page: 0,
      pageName: undefined,
      id: 'R1',
      name: '回転数を保つ',
      satisfy: [{ id: 'Motor', label: 'Motor' }],
      verify: [
        { id: 'T2', label: '負荷試験' },
        { id: 'T1', label: '回転数試験' },
      ],
    });
    // グループの中の要求も出る
    expect(table(`group g [G] {\n${req('R', '1')}}\n`)).toEqual([['1', '', '']]);
    expect(table('a [A]\n')).toEqual([]);
  });

  // @verifies SPEC-VSC-025
  it('UT-TRC-02 ラベルで書いた関係も数え、同じ相手は 1 度だけ数える', () => {
    const lines = ['T1 --> R1 : <<verify>>', 'T1 -verify-> R1', 'R1 <-- T1 : <<verify>>'];
    for (const line of lines) expect(table(`${NODES}${line}\n`)[0]).toEqual(['REQ-001', '', 'T1']);
    expect(table(`${NODES}${lines.join('\n')}\n`)[0]).toEqual(['REQ-001', '', 'T1']);
  });

  // @verifies SPEC-VSC-025
  it('UT-TRC-03 逆向き・ほかの種類・包含は数えない', () => {
    const lines = [
      'R1 -verify-> T1',
      'R1 --> T1 : <<verify>>',
      'T1 <-- R1 : <<verify>>',
      'T1 -trace-> R1',
      'R1 -deriveReqt-> R2',
      'R2 +-- R1',
      'T1 -> R1 : <<verify>>',
      'T1 --> R1 : verify',
    ];
    expect(table(`${NODES}${lines.join('\n')}\n`)).toEqual([
      ['REQ-001', '', ''],
      ['REQ-002', '', ''],
    ]);
  });

  // @verifies SPEC-VSC-025
  it('UT-TRC-04 別ページの同じ名前と、番号が同じ別の要求を混同しない', () => {
    const text = `=== 駆動系
${req('R1', 'X')}${req('R2', 'X')}T [T]
T -verify-> R1
=== 制御系
${req('R1', 'X')}T [別の T]
T -satisfy-> R1
`;
    expect(table(text)).toEqual([
      ['X', '', 'T'],
      ['X', '', ''],
      ['X', 'T', ''],
    ]);
    const rows = traceRequirements(text);
    expect(rows.map((r) => r.pageName)).toEqual(['駆動系', '駆動系', '制御系']);
    expect(rows[2]?.satisfy).toEqual([{ id: 'T', label: '別の T' }]);
    expect(rows.map((r) => findRequirement(text, r)?.line)).toEqual([1, 5, 12]);
  });

  // @verifies SPEC-VSC-026
  it('UT-TRC-05 一覧を開いた後にテキストが変わっても、要求の行を見つける', () => {
    const [, second] = traceRequirements(NODES);
    if (!second) throw new Error('要求がない');
    expect(findRequirement(`# メモ\n\n${NODES}`, second)).toMatchObject({ line: 6, start: 0 });
    expect(findRequirement(`group g [G] {\n  ${req('R2', '9')}}\n`, second)).toMatchObject({
      line: 1,
      start: 2,
    });
    expect(findRequirement(NODES.replace('R2 [', 'R9 ['), second)).toBeUndefined();
    // 前にページを足しても、名前で見つける。同じ名前のページがあれば、順番も見る
    const text = `=== P\n${req('R', '1')}`;
    const [row] = traceRequirements(text);
    if (!row) throw new Error('要求がない');
    expect(findRequirement(`=== 前\na [A]\n${text}`, row)?.line).toBe(3);
    expect(findRequirement(`${text}${text}`, row)?.line).toBe(1);
    expect(findRequirement(`${text}${text}`, { ...row, page: 1 })?.line).toBe(6);
  });

  // @verifies SPEC-VSC-026
  it('UT-TRC-06 書いた文字をそのまま出し、HTML として動かさない', () => {
    const text = `=== <b>P&Q\n${req('R1', '"1"', '<img src=x onerror=alert(1)>')}${req('R2', '', '')}T [T] @testCase\nT -verify-> R1\n`;
    const html = traceHtml(traceRequirements(text), 'abc', 'ja');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b>');
    expect(html).toContain('&#60;b&#62;P&#38;Q');
    expect(html).toContain("script-src 'nonce-abc'");
    expect(html.match(/class="none"/g)).toHaveLength(3);
    // 番号も名前も空なら id を押せる
    expect(html).toContain('<button data-row="1">R2</button>');
    // 見出しのないテキストには、ページの欄を出さない
    const columns = (t: string) =>
      traceHtml(traceRequirements(t), 'n', 'ja').match(/<th /g)?.length;
    expect([columns(text), columns(NODES)]).toEqual([5, 4]);
    expect(traceHtml([], 'n', 'ja', '<だめ>')).toContain('<p role="alert">&#60;だめ&#62;</p>');
  });

  // @verifies SPEC-CLI-014
  it('UT-TRC-07 Markdown の表でも同じ中身を出し、書いた文字で表を崩さない', () => {
    const text = `${NODES}Motor -satisfy-> R1\nT1 -verify-> R1\nT2 -verify-> R1\n`;
    expect(traceMarkdown(traceRequirements(text)).split('\n')).toEqual([
      '| 要求番号 | 要求名 | satisfy | verify |',
      '| --- | --- | --- | --- |',
      '| REQ-001 | 回転数を保つ | Motor | T1 回転数試験, T2 負荷試験 |',
      '| REQ-002 | 過熱を検出する | なし | なし |',
    ]);
    const [row] = traceRequirements(text);
    const odd = {
      ...(row as NonNullable<typeof row>),
      pageName: 'a|b',
      number: 'REQ_1_a',
      name: '<b>*x*\n_y_ [z](u) `c` \\ &lt; P&Q',
      file: 'docs/a.drawio',
    };
    const empty = { ...odd, number: '', name: '' };
    const lines = traceMarkdown([odd, empty]).split('\n');
    expect(lines[0]).toBe('| ファイル | ページ | 要求番号 | 要求名 | satisfy | verify |');
    expect(lines[2]).toContain(
      '| docs/a.drawio | a\\|b | REQ_1_a | \\<b>\\*x\\* \\_y\\_ \\[z](u) \\`c\\` \\\\ \\&lt; P&Q |',
    );
    expect(lines[3]).toContain('| a\\|b |  | R1 |');
  });
});
