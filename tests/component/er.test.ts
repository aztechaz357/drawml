import { describe, expect, it } from 'vitest';
import { completeId } from '../../src/core/complete';
import { DrawioFile } from '../../src/core/drawio';
import { extract } from '../../src/core/extract';
import { format } from '../../src/core/formatter';
import { ARROWS, ER_ARROWS, flipArrow, isRelation } from '../../src/core/model';
import { parse } from '../../src/core/parser';
import { patch } from '../../src/core/patch';
import { pull } from '../../src/core/pull';
import { mentions } from '../../src/core/rename';
import { arrowOf, newEdgeStyle, withArrow } from '../../src/core/style';
import { box, compress, line, wrap } from '../fixtures';

const HEAD = 'a [A]\nb [B]\n\n';
const diagram = (text: string) => {
  const result = parse(text);
  expect(result.errors, text).toEqual([]);
  return result.diagram;
};
const drawn = (style: string, label = '') =>
  wrap(
    [box('a', 'A', [0, 0]), box('b', 'B', [400, 0]), line('e', 'a', 'b', label, style)].join('\n'),
  );
const styleIn = (xml: string) =>
  [...DrawioFile.parse(xml).cells.values()].find((c) => c.isEdge)?.style ?? '';

// パレットの線のスタイル
const ER = 'edgeStyle=entityRelationEdgeStyle;fontSize=12;html=1;';
const PALETTE = [
  [`${ER}endArrow=ERzeroToMany;endFill=1;`, '--0..*'],
  [`${ER}endArrow=ERoneToMany;`, '--1..*'],
  [`${ER}endArrow=ERmandOne;`, '--1..1'],
  [`${ER}endArrow=ERmandOne;startArrow=ERmandOne;`, '1..1--1..1'],
  [`${ER}endArrow=ERone;endFill=1;`, '--1'],
  [`${ER}endArrow=ERzeroToOne;endFill=1;`, '--0..1'],
  [`${ER}endArrow=ERmany;`, '--*'],
  [`${ER}endArrow=ERmany;startArrow=ERmany;`, '*--*'],
  [`${ER}endArrow=ERzeroToMany;startArrow=ERzeroToOne;`, '0..1--0..*'],
  [`${ER}endArrow=ERoneToMany;startArrow=ERmandOne;dashed=1;`, '1..1---1..*'],
  [`${ER}endArrow=none;startArrow=ERone;`, '1--'],
] as const;

describe('ER 図の多重度', () => {
  // @verifies SPEC-DSL-016
  it('UT-ER-01 線の両端に多重度を書け、片方だけでも、点線でも、ラベルを付けても書ける', () => {
    expect(ER_ARROWS).toHaveLength(96);
    const text = `${HEAD}${ER_ARROWS.map((k) => `a ${k} b\na ${k} b : 持つ\n`).join('')}`;
    const d = diagram(text);
    expect(d.edges.filter((_, i) => i % 2 === 0).map((e) => e.arrow)).toEqual(ER_ARROWS);
    expect(format(d)).toBe(text);
    for (const arrow of ER_ARROWS) expect(flipArrow(flipArrow(arrow))).toBe(arrow);
    expect(flipArrow('1---0..*')).toBe('0..*---1');
  });

  // @verifies SPEC-DSL-016
  it('UT-ER-02 数字の id への矢印と取り違えず、id の候補と名前の変更も効く', () => {
    const ids = 'a [A]\na1 [B]\n1 [C]\n1b [D]\n\n';
    for (const [written, source, arrow, target] of [
      ['a--1', 'a', '--', '1'],
      ['a --1', 'a', '--', '1'],
      ['a --1 : x', 'a', '--', '1'],
      ['a1--1b', 'a1', '--', '1b'],
      ['a1 -- 1b', 'a1', '--', '1b'],
      ['a ---1', 'a', '---', '1'],
      ['1--1', '1', '--', '1'],
      ['1 1--1 1', '1', '1--1', '1'],
      ['a 1--1', 'a', '1--', '1'],
      ['a 1--b1', undefined],
    ] as const) {
      const result = parse(ids + written);
      if (source === undefined) expect(result.errors, written).toHaveLength(1);
      else expect(result.diagram.edges, written).toMatchObject([{ source, arrow, target }]);
    }
    const last = mentions(`${ids}1 1--1 1`).slice(-2);
    expect(last.map((m) => [m.id, m.start])).toEqual([
      ['1', 0],
      ['1', 7],
    ]);
    expect(parse('1 [A]\n1 1--1 x').errors).toMatchObject([{ start: 7 }]);
    expect(completeId(`${HEAD}a 1--0..* `, 3, 10)?.nodes).toHaveLength(2);
    expect(completeId(`${HEAD}a --* b`, 3, 7)).toMatchObject({ start: 6, end: 7 });
  });

  // @verifies SPEC-DSL-016
  it('UT-ER-03 よくある別の書き方には候補を出し、使えない多重度は知らせる', () => {
    for (const [wrong, right] of [
      ['1--n', '1--*'],
      ['1--N', '1--*'],
      ['n--m', '*--*'],
      ['1--0..n', '1--0..*'],
      ['1..N---1', '1..*---1'],
      ['1-*', '1--*'],
      ['1 -- *', '1--*'],
      ['||--o{', '1..1--0..*'],
      ['}|--o|', '1..*--0..1'],
    ]) {
      const text = `${HEAD}  a ${wrong} b : x`;
      const [error, ...rest] = parse(text).errors;
      expect(error, wrong).toMatchObject({
        line: 4,
        start: 4,
        end: 4 + (wrong?.length ?? 0),
        fix: right,
      });
      expect(rest).toEqual([]);
    }
    expect(parse(`${HEAD}a 1--2..5 b`).errors).toMatchObject([{ line: 4, start: 2, end: 9 }]);
    expect(parse(`${HEAD}a 1--2..5 b`).errors[0]?.fix).toBeUndefined();
    // ふつうの文は、多重度の間違いとはみなさない
    const plain = parse('x y z').errors[0]?.message;
    expect(parse('a - b').errors[0]?.message).toBe(plain);
    expect(parse('foo bar-baz qux').errors[0]?.message).toBe(plain);
  });

  // @verifies SPEC-EXT-015 SPEC-PAT-001
  it('UT-ER-04 パレットの線の両端を読み、変えなければ全ての文字を保つ', () => {
    for (const [style, arrow] of PALETTE) {
      for (const xml of [drawn(style, 'x'), compress(drawn(style, 'x'))]) {
        const { text } = extract(xml);
        expect(text, style).toBe(`${HEAD}a ${arrow} b : x\n`);
        expect(patch(xml, diagram(text))).toMatchObject({ changed: false, xml });
        expect(pull(xml, text, text)).toMatchObject({ text, xml, conflicts: [] });
      }
    }
    // 多重度でない矢じりと組になった線は、ふつうの矢印のまま読む
    for (const [style, arrow] of [
      ['startArrow=ERmany;html=1;', '<->'],
      ['startArrow=diamondThin;endArrow=ERmany;', '<->'],
      ['startArrow=ERmany;endArrow=open;dashed=1;', '<-->'],
    ] as const) {
      expect(arrowOf(style), style).toBe(arrow);
    }
  });

  // @verifies SPEC-PAT-033
  it('UT-ER-05 新しく書くと、パレットと同じ端の形になる', () => {
    for (const [arrow, start, end] of [
      ['1--0..*', 'ERone', 'ERzeroToMany'],
      ['1..1--1..*', 'ERmandOne', 'ERoneToMany'],
      ['0..1---*', 'ERzeroToOne', 'ERmany'],
      ['--*', 'none', 'ERmany'],
      ['1--', 'ERone', 'none'],
    ]) {
      const { xml, warnings } = patch('', diagram(`${HEAD}a ${arrow} b\n`));
      expect(warnings).toEqual([]);
      const style = styleIn(xml).split(';');
      expect(style).toContain(`startArrow=${start}`);
      expect(style).toContain(`endArrow=${end}`);
      expect(style.includes('dashed=1')).toBe(arrow?.includes('---'));
      expect(extract(xml).text).toBe(`${HEAD}a ${arrow} b\n`);
    }
  });

  // @verifies SPEC-PAT-033 SPEC-PUL-014
  it('UT-ER-06 どの矢印との間でも、テキストからも図からも変えられ、色と変えない端は残る', () => {
    const others = ARROWS.filter((a) => !isRelation(a) && !a.includes('o)') && !a.includes('(o'));
    const some = ['1--0..*', '*---1', '--1..*', '0..1--', '1..1--1..1'] as const;
    const all = [...others, ...some];
    for (const style of [
      ...PALETTE.map(([s]) => s),
      ...all.map(newEdgeStyle),
      'startArrow=ERmany;',
    ]) {
      for (const to of all) {
        const out = withArrow(`${style}strokeColor=red;`, to);
        expect(arrowOf(out), `${style} → ${to}`).toBe(to);
        expect(out).toContain('strokeColor=red;');
      }
    }
    for (const from of all) {
      const before = `${HEAD}a ${from} b : x\n`;
      const xml = patch('', diagram(before)).xml;
      for (const to of all) {
        const after = `${HEAD}a ${to} b : x\n`;
        const next = patch(xml, diagram(after), diagram(before)).xml;
        expect(extract(next).text, `${from} → ${to}`).toBe(after);
        expect(pull(next, before, before)).toMatchObject({ text: after, conflicts: [] });
      }
    }
    expect(withArrow(`${ER}startArrow=ERone;startSize=9;endArrow=ERone;endSize=9;`, '1--*')).toBe(
      `${ER}startArrow=ERone;startSize=9;endArrow=ERmany;endSize=9;`,
    );
  });

  // @verifies SPEC-PUL-014
  it('UT-ER-07 多重度を書いていない前からのテキストは、図の線を変えずに、多重度の書き方に変わる', () => {
    for (const [style, arrow] of PALETTE) {
      const xml = drawn(style, 'x');
      for (const plain of ['->', '<->', '--', '<--']) {
        const old = `# メモ\n${HEAD}a  ${plain}  b : x\n`;
        // 取り込む前に反映しても、線は変わらない
        expect(patch(xml, diagram(old), diagram(old))).toMatchObject({ changed: false, xml });
        for (const base of [old, undefined]) {
          const pulled = pull(xml, old, base);
          expect(pulled).toMatchObject({ xml, conflicts: [] });
          expect(pulled.text, style).toBe(old.replace(plain, arrow));
          expect(patch(pulled.xml, diagram(pulled.text), diagram(pulled.base)).xml).toBe(xml);
        }
      }
    }
  });

  // @verifies SPEC-PUL-014 SPEC-PUL-012
  it('UT-ER-08 空白を空けずに書いた矢印には、書き換えるときに空白を足す', () => {
    for (const [style, arrow] of [
      [`${ER}startArrow=ERone;endArrow=ERmany;`, '1--*'],
      ['endArrow=block;endFill=0;', '-inherit->'],
      ['endArrow=diamondThin;endFill=1;', '<-compose-'],
    ] as const) {
      const old = `${HEAD}a->b : x\n`;
      expect(pull(drawn(style, 'x'), old, old)).toMatchObject({
        text: `${HEAD}a ${arrow} b : x\n`,
        conflicts: [],
      });
    }
  });
});
