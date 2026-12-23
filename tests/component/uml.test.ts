import { describe, expect, it } from 'vitest';
import { completeId } from '../../src/core/complete';
import { DrawioFile } from '../../src/core/drawio';
import { extract } from '../../src/core/extract';
import { format } from '../../src/core/formatter';
import { ARROWS, flipArrow, isRelation, UML } from '../../src/core/model';
import { parse } from '../../src/core/parser';
import { patch } from '../../src/core/patch';
import { pull } from '../../src/core/pull';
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
  [...DrawioFile.parse(xml).cells.values()].find((c) => c.isEdge)?.style;

// パレットの線のスタイル（従来の UML と UML 2.5）
const PALETTE = [
  ['endArrow=block;endSize=16;endFill=0;html=1;', '-inherit->'],
  ['endArrow=block;html=1;rounded=0;endFill=0;labelBackgroundColor=none;endSize=8;', '-inherit->'],
  ['endArrow=block;dashed=1;endFill=0;endSize=12;html=1;', '-realize->'],
  ['endArrow=block;startArrow=none;endFill=0;startFill=0;endSize=8;html=1;dashed=1;', '-realize->'],
  ['endArrow=diamondThin;endFill=0;endSize=24;html=1;', '<-aggregate-'],
  ['endArrow=diamondThin;endFill=1;endSize=24;html=1;', '<-compose-'],
  [
    'endArrow=none;startArrow=diamondThin;endFill=0;startFill=0;html=1;startSize=8;',
    '-aggregate->',
  ],
  ['endArrow=none;startArrow=diamondThin;endFill=0;startFill=1;html=1;startSize=8;', '-compose->'],
  [
    'endArrow=open;html=1;endSize=12;startArrow=diamondThin;startSize=14;startFill=1;',
    '-compose->',
  ],
  ['endArrow=none;startArrow=block;startFill=0;html=1;', '<-inherit-'],
] as const;

describe('UML のクラスの関係', () => {
  // @verifies SPEC-DSL-014
  it('UT-UML-01 4 種類の関係を、どちら向きにも、ラベルを付けても書ける', () => {
    expect(UML).toEqual(['inherit', 'realize', 'aggregate', 'compose']);
    const text = `${HEAD}${UML.map((k) => `a -${k}-> b\nb <-${k}- a : 1..*\n`).join('')}`;
    expect(format(diagram(text))).toBe(text);
    for (const kind of UML) expect(flipArrow(`-${kind}->`)).toBe(`<-${kind}-`);
    for (const arrow of ARROWS.filter((a) => !isRelation(a))) {
      expect(flipArrow(flipArrow(arrow))).toBe(arrow);
    }
    // 前からある、矢印の名前と同じ文字で始まる id
    const old = 'a [A]\ninherit-b [B]\na <-inherit-b';
    expect(diagram(old).edges).toMatchObject([{ arrow: '<-', target: 'inherit-b' }]);
    expect(completeId(`${HEAD}a <-compose- `, 3, 13)?.nodes).toHaveLength(2);
  });

  // @verifies SPEC-DSL-014
  it('UT-UML-02 よくある別の言い方と書き間違いには、近い種類を候補に出す', () => {
    for (const [wrong, right] of [
      ['inherits', 'inherit'],
      ['extends', 'inherit'],
      ['implements', 'realize'],
      ['Realise', 'realize'],
      ['composes', 'compose'],
      ['agregate', 'aggregate'],
    ]) {
      expect(parse(`${HEAD}a -${wrong}-> b`).errors, wrong).toMatchObject([{ fix: `-${right}->` }]);
    }
  });

  // @verifies SPEC-EXT-013 SPEC-PAT-001
  it('UT-UML-03 パレットの線を関係として読み、変えなければ全ての文字を保つ', () => {
    for (const [style, arrow] of PALETTE) {
      for (const xml of [drawn(style, 'x'), compress(drawn(style, 'x'))]) {
        const { text } = extract(xml);
        expect(text, style).toBe(`${HEAD}a ${arrow} b : x\n`);
        expect(patch(xml, diagram(text))).toMatchObject({ changed: false, xml });
        expect(pull(xml, text, text)).toMatchObject({ text, xml, conflicts: [] });
      }
    }
  });

  // @verifies SPEC-EXT-013
  it('UT-UML-04 似ているだけの矢じりは、ふつうの矢印のまま読む', () => {
    for (const [style, arrow] of [
      ['endArrow=block;html=1;', '->'],
      ['endArrow=block;endFill=1;dashed=1;', '-->'],
      ['startArrow=block;startFill=0;endArrow=block;endFill=0;', '<->'],
      ['startArrow=diamondThin;endArrow=diamondThin;', '<->'],
      ['startArrow=diamondThin;endArrow=ERmany;', '<->'],
      ['startArrow=diamond;endArrow=none;dashed=1;', '<--'],
      ['endArrow=classic;endFill=0;', '->'],
    ] as const) {
      expect(arrowOf(style), style).toBe(arrow);
    }
  });

  // @verifies SPEC-PAT-031
  it('UT-UML-05 新しく書くと、パレットと同じ矢じりになる', () => {
    for (const [arrow, ...expected] of [
      ['-inherit->', 'endArrow=block', 'endFill=0', 'endSize=16'],
      ['-realize->', 'endArrow=block', 'endFill=0', 'endSize=12', 'dashed=1'],
      ['-aggregate->', 'startArrow=diamondThin', 'startFill=0', 'startSize=24', 'endArrow=none'],
      ['-compose->', 'startArrow=diamondThin', 'startFill=1', 'startSize=24', 'endArrow=none'],
      ['<-compose-', 'endArrow=diamondThin', 'endFill=1', 'endSize=24'],
    ]) {
      const style = styleIn(patch('', diagram(`${HEAD}a ${arrow} b\n`)).xml) ?? '';
      for (const s of expected) expect(style.split(';'), arrow).toContain(s);
      expect(style.includes('dashed'), arrow).toBe(arrow === '-realize->');
    }
  });

  // @verifies SPEC-PAT-031 SPEC-PUL-012
  it('UT-UML-06 どの矢印からどの矢印へも、テキストからも図からも変えられ、色は残る', () => {
    const styles = [...PALETTE.map(([s]) => s), ...ARROWS.map(newEdgeStyle), 'html=1;'].filter(
      (s) => !s.includes('oval'),
    );
    const plain = ARROWS.filter((a) => !isRelation(a) && !a.includes('o'));
    const all = [...plain, '-compose->', '<-compose-'] as const;
    for (const style of styles) {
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
    // 似た種類の間では、大きさと反対側の矢じりも残す
    const composed = 'endArrow=open;endSize=12;startArrow=diamondThin;startSize=14;startFill=1;';
    expect(withArrow(composed, '-aggregate->')).toBe(composed.replace('Fill=1', 'Fill=0'));
    expect(withArrow('endArrow=block;endSize=8;endFill=0;', '-realize->')).toBe(
      'endArrow=block;endSize=8;endFill=0;dashed=1;',
    );
  });

  // @verifies SPEC-PUL-012
  it('UT-UML-07 -> と書いた前からのテキストは、図の矢じりを変えずに、関係の書き方に変わる', () => {
    for (const [style, arrow] of PALETTE) {
      const xml = drawn(style, 'x');
      for (const plain of ['->', '-->', '<->', '<-']) {
        const old = `# メモ\n${HEAD}a  ${plain}  b : x\n`;
        for (const base of [old, undefined]) {
          const pulled = pull(xml, old, base);
          expect(pulled).toMatchObject({ xml, conflicts: [] });
          expect(pulled.text, style).toBe(old.replace(plain, arrow));
          expect(patch(pulled.xml, diagram(pulled.text), diagram(pulled.base)).xml).toBe(xml);
        }
      }
    }
  });
});
