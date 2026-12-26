import { describe, expect, it } from 'vitest';
import { compareBook } from '../../src/core/compare';
import { completeId } from '../../src/core/complete';
import { DrawioFile } from '../../src/core/drawio';
import { checkBook, extractBook, patchBook, pullBook, settleBook } from '../../src/core/pages';
import { mentionsAt } from '../../src/core/rename';
import { box, wrap } from '../fixtures';

const RESISTOR =
  'pointerEvents=1;verticalLabelPosition=bottom;shadow=0;dashed=0;align=center;html=1;verticalAlign=top;shape=mxgraph.electrical.resistors.resistor_1;strokeColor=#FF0000;';
const FIGURE = wrap(
  [
    box('r1', 'R1', [40, 40, 100, 20], RESISTOR),
    box('b', '<b>B</b>', [40, 200, 120, 60], 'rounded=0;whiteSpace=wrap;html=1;'),
    box('db', 'DB', [300, 200, 70, 90], 'shape=cylinder3;html=1;fillColor=#00FF00;'),
    box('plain', 'P', [500, 200, 50, 50], 'shape=mxgraph.basic.star;'),
  ].join('\n'),
);
const BASE = extractBook(FIGURE).text;

/** 保存したときと同じ順に反映する。 */
function save(text: string, source = FIGURE, base: string | undefined = BASE) {
  expect(checkBook(text), text).toEqual([]);
  const isNew = { text, xml: source, base: undefined, conflicts: [] };
  const pulled = source === '' ? isNew : pullBook(source, text, base);
  const patched = patchBook(pulled.xml, pulled.text, pulled.base);
  return {
    xml: patched.xml,
    text: settleBook(patched.xml, pulled.text),
    notes: [...pulled.conflicts, ...patched.warnings],
  };
}
const cell = (xml: string, id: string) => {
  const found = DrawioFile.parse(xml).cells.get(id);
  if (!found) throw new Error(id);
  const { width, height } = found.rect;
  return { style: found.style, label: found.label, width, height, rect: found.rect };
};
const messages = (text: string) =>
  checkBook(text).map((e) => `${e.line}:${e.start}-${e.end} ${e.message}`);

describe('見本と同じ見た目の図形', () => {
  // @verifies SPEC-PAT-046 SPEC-PAT-047 SPEC-DSL-022
  it('UT-LIK-01 見本と同じスタイルと大きさで新しくでき、@like はテキストから消える', () => {
    const text = `${BASE}r2 [R2]  @like(r1)  \nd2 [D2] @like(db)\nr1 -> r2\n`;
    const { xml, text: after, notes } = save(text);
    expect(notes).toEqual([]);
    expect(cell(xml, 'r2')).toMatchObject({ style: RESISTOR, label: 'R2', width: 100, height: 20 });
    expect(cell(xml, 'd2')).toMatchObject({ width: 70, height: 90 });
    expect(cell(xml, 'r1')).toEqual(cell(FIGURE, 'r1'));
    // ふつうの新しい図形と同じように、空いているところに置く
    const [a, b] = [cell(xml, 'r1').rect, cell(xml, 'r2').rect];
    expect(b.x >= a.x + a.width || b.y >= a.y + a.height).toBe(true);
    // 名前のある形なら、その名前に置き換わる
    expect(after).toBe(`${BASE}r2 [R2]\nd2 [D2] @cylinder\nr1 -> r2\n`);
    expect(compareBook(xml, after)).toEqual([]);
    expect(save(after, xml, after)).toEqual({ xml, text: after, notes: [] });
  });

  // @verifies SPEC-PAT-047
  it('UT-LIK-02 見本を後で変えたり消したりしても、作った図形は変わらない', () => {
    const made = save(`${BASE}r2 [R2] @like(r1)\n`);
    const changed = made.xml.replace('#FF0000', '#0000FF');
    expect(cell(changed, 'r1').style).not.toBe(RESISTOR);
    const without = made.text.replace(/^r1 .*\n/m, '');
    const { xml, notes } = save(without, changed, made.text);
    expect(notes).toEqual([]);
    expect(DrawioFile.parse(xml).cells.has('r1')).toBe(false);
    expect(cell(xml, 'r2').style).toBe(RESISTOR);
  });

  // @verifies SPEC-PAT-046
  it('UT-LIK-03 すでにある図形に付けると、中心とラベルを残して見た目を合わせる', () => {
    const { xml, text } = save(BASE.replace(/^b .*$/m, 'b [B] @like(r1)'));
    const b = cell(xml, 'b');
    expect(b).toMatchObject({
      style: RESISTOR,
      label: '<b>B</b>',
    });
    expect(b.rect).toEqual({ x: 50, y: 220, width: 100, height: 20 });
    expect(text).toContain('b [B]\n');
    // もう同じなら、図は 1 文字も変わらない
    expect(save(text.replace('b [B]', 'b [B] @like(r1)'), xml, text).xml).toBe(xml);
  });

  // @verifies SPEC-PAT-046
  it('UT-LIK-04 見本のラベルが HTML かどうかに、ラベルの書き方を合わせる', () => {
    const { xml, text } = save(
      `${BASE.replace(/^b .*$/m, 'b [B] @like(plain)')}p2 [x < y & z] @like(plain)\n`,
    );
    expect(cell(xml, 'b').label).toBe('B');
    expect(cell(xml, 'p2').label).toBe('x < y & z');
    expect(compareBook(xml, text)).toEqual([]);
  });

  // @verifies SPEC-PAT-046
  it('UT-LIK-05 見本も新しい図形でよく、続けてたどれる', () => {
    const { xml, text } = save('c [C] @like(a)\na [A] @like(k)\nk [K] @hexagon\n', '', undefined);
    expect(cell(xml, 'c').style).toBe(cell(xml, 'k').style);
    expect(text).toBe('c [C] @hexagon\na [A] @hexagon\nk [K] @hexagon\n');
  });

  // @verifies SPEC-DSL-022
  it('UT-LIK-06 見本がない・使えない・自分に戻るときと、書き方の間違いを知らせる', () => {
    expect(messages('a [A] @like(zz)\n')).toEqual(['1:12-14 「zz」は定義されていません']);
    const cards = 'c [C] @class\ngroup g [G] {\n}\n';
    expect(messages(`${cards}a [A] @like(c)\nb [B] @like(g)\n`)).toEqual([
      expect.stringMatching(/^4:12-13 「c」は @like の見本にできません/),
      expect.stringMatching(/^5:12-13 「g」は @like の見本にできません/),
    ]);
    expect(messages('a [A] @like(a)\n')).toHaveLength(1);
    expect(messages('a [A] @like(b)\nb [B] @like(a)\nc [C] @like(a)\n')).toHaveLength(2);
    for (const wrong of ['@like', '@like()', '@like(b', '@like(b,c)', '@Like(b)']) {
      expect(messages(`b [B]\na [A] ${wrong}\n`), wrong).toEqual([
        `2:6-${6 + wrong.length} @like(id) のように、見本にする図形の id を書いてください`,
      ]);
    }
    expect(messages('a [A]\ngroup g [G] @like(a) {\n}\n')).toHaveLength(1);
  });

  // @verifies SPEC-PAT-046
  it('UT-LIK-07 見本が図で消えたり、中に図形が入ったりしていれば、ふつうの図形で作って知らせる', () => {
    const text = `${BASE}r2 [R2] @like(r1)\n`;
    const gone = patchBook(FIGURE, BASE.replace(/^r1 .*\n/m, ''), BASE).xml;
    const { xml, text: after, notes } = save(text, gone);
    expect(notes.join('\n')).toContain('「r1」は図で消されています');
    expect(cell(xml, 'r2').label).toBe('R2');
    expect(after).toMatch(/^r1 +\[R1\]$/m);
    expect(after).toContain('r2 [R2]\n');

    const inside =
      '<mxCell id="in" value="I" vertex="1" parent="r1"><mxGeometry as="geometry" /></mxCell></root>';
    const group = patchBook(FIGURE.replace('</root>', inside), text);
    expect(group.warnings.join('\n')).toContain('「r1」が図で 1 つの図形になっていない');
    expect(cell(group.xml, 'r2').style).not.toBe(RESISTOR);
  });

  // @verifies SPEC-PUL-019
  it('UT-LIK-08 図で同時に形を変えていても、@like の方を残して知らせる', () => {
    const changed = FIGURE.replace('rounded=0;', 'rounded=1;');
    const { xml, notes } = save(BASE.replace(/^b .*$/m, 'b [B] @like(r1)'), changed);
    expect(notes).toHaveLength(1);
    expect(cell(xml, 'b').style).toBe(RESISTOR);
  });

  // @verifies SPEC-VSC-028 SPEC-VSC-015
  it('UT-LIK-09 見本の id も、候補・名前の変更・定義への移動の対象になる', () => {
    const at = (line: string) => {
      const column = line.indexOf('|');
      const text = `web [W]\nc [C] @class\ngroup g [G] {\n}\n${line.replace('|', '')}`;
      const found = completeId(text, 4, column);
      return found && [found.start, found.end, ...found.nodes.map((n) => n.id)];
    };
    expect(at('a [A] @like(|')).toEqual([12, 12, 'web']);
    expect(at('a [A] @like(w|x)')).toEqual([12, 14, 'web']);
    expect(at('a [A] @like(web)|')).toBeUndefined();
    expect(at('# a [A] @like(|')).toBeUndefined();

    const text = 'web [W]\n  a [@like(web)]  @like(web)\n';
    const found = mentionsAt(text, 0, 0);
    expect(found.map((m) => [m.line, m.start, m.isDefinition])).toEqual([
      [0, 0, true],
      [1, 24, false],
    ]);
    expect(mentionsAt(text, 1, 25)).toEqual(found);
  });

  // @verifies SPEC-PAT-047 SPEC-CLI-008
  it('UT-LIK-10 ページ・改行・ラベルの中の同じ文字を保ち、反映前は図との違いとして示す', () => {
    const text =
      '=== A\r\n# x @like(a)\r\na [A] @cloud\r\n\r\n=== B\r\na [@like(a)]\r\nb [@like(a)] @like(a)\r\n';
    const { xml, text: after } = save(text, '', undefined);
    expect(after).toBe(text.replace('b [@like(a)] @like(a)', 'b [@like(a)]'));
    expect(compareBook(xml, text)).toHaveLength(1);
    expect(compareBook(xml, after)).toEqual([]);
  });
});
