import { describe, expect, it } from 'vitest';
import { DrawioFile } from '../../src/core/drawio';
import { extract } from '../../src/core/extract';
import { closestShape } from '../../src/core/icons';
import { parse } from '../../src/core/parser';
import { patch } from '../../src/core/patch';
import { pull } from '../../src/core/pull';
import { shapeOf, withShape } from '../../src/core/style';
import { box, wrap } from '../fixtures';

const NAMES = ['start', 'end', 'package', 'component', 'subprocess', 'parallelogram'] as const;
/** Draw.io のパレットから置いたときのスタイルと大きさ。 */
const PALETTE = [
  ['start', 'ellipse;html=1;shape=startState;fillColor=#000000;strokeColor=#ff0000;', 30, 30],
  ['start', 'ellipse;fillColor=strokeColor;html=1;', 30, 30],
  ['end', 'ellipse;html=1;shape=endState;fillColor=#000000;strokeColor=#ff0000;', 30, 30],
  ['end', 'ellipse;html=1;shape=endState;fillColor=strokeColor;', 30, 30],
  [
    'package',
    'shape=folder;fontStyle=1;spacingTop=10;tabWidth=40;tabHeight=14;tabPosition=left;html=1;whiteSpace=wrap;',
    70,
    50,
  ],
  [
    'component',
    'shape=module;align=left;spacingLeft=20;align=center;verticalAlign=top;whiteSpace=wrap;html=1;',
    100,
    50,
  ],
  ['subprocess', 'shape=process;whiteSpace=wrap;html=1;backgroundOutline=1;', 120, 60],
  [
    'parallelogram',
    'shape=parallelogram;perimeter=parallelogramPerimeter;whiteSpace=wrap;html=1;shapeInside=1;fixedSize=1;',
    120,
    60,
  ],
] as const;

const diagram = (text: string) => {
  const result = parse(text);
  expect(result.errors, text).toEqual([]);
  return result.diagram;
};
const save = (xml: string, next: string, base?: string) => {
  const pulled = pull(xml, next, base);
  return {
    text: pulled.text,
    xml: patch(pulled.xml, diagram(pulled.text), diagram(pulled.base)).xml,
  };
};
const cell = (xml: string, id: string) => {
  const found = DrawioFile.parse(xml).cells.get(id);
  if (!found) throw new Error(id);
  return found;
};
const items = (style: string) =>
  new Map(
    style.split(';').map((s): [string, string | undefined] => {
      const [key = '', value] = s.split('=');
      return [key, value];
    }),
  );
const ONE = wrap(box('a', 'A', [100, 100]));

describe('状態遷移図やフロー図の形', () => {
  // @verifies SPEC-EXT-018
  it.each(PALETTE)('UT-SHP-01 パレットから置いた %s を、名前で読む', (shape, style, w, h) => {
    const xml = wrap(box('a', 'A', [0, 0, w, h], style));
    expect(extract(xml).text).toBe(`a [A]  @${shape}\n`);
  });

  // @verifies SPEC-EXT-018
  it('UT-SHP-02 パレットのコンポーネントに付く小さな印には、名前を付けない', () => {
    expect(shapeOf('shape=module;jettyWidth=8;jettyHeight=4;')).toBeUndefined();
    expect(shapeOf('shape=component;jettyWidth=8;jettyHeight=4;')).toBeUndefined();
  });

  // @verifies SPEC-PAT-037
  it('UT-SHP-03 テキストから、パレットと同じ形で作る', () => {
    const text = `${NAMES.map((name) => `${name} []  @${name}`).join('\n')}\n`;
    const { xml } = save(wrap(''), text);
    expect(extract(xml).text.replace(/ +/g, ' ')).toBe(text.replace(/ +/g, ' '));
    for (const [name, style] of PALETTE) {
      const made = items(cell(xml, name).style);
      for (const [key, value] of items(style)) {
        // 開始点と終了点の色は、図の線の色に合わせる
        if (!/^(fill|stroke)Color$/.test(key)) expect(made.get(key), `${name} ${key}`).toBe(value);
      }
    }
    for (const id of ['start', 'end']) {
      expect(cell(xml, id).rect).toMatchObject({ width: 30, height: 30 });
      expect(cell(xml, id).style).toContain('fillColor=strokeColor;');
    }
  });

  // @verifies SPEC-PAT-037
  it.each(PALETTE)('UT-SHP-04 前の版のテキストには名前を足すだけで、%s の図は変えない', (...p) => {
    const [shape, style, w, h] = p;
    const xml = wrap(box('a', 'A', [0, 0, w, h], style));
    for (const old of ['a [A]\n', 'a [A] @rect\n', 'a [A] @ellipse\n']) {
      for (const base of [old, undefined]) {
        const saved = save(xml, old, base);
        expect(saved.xml, old).toBe(xml);
        if (old === 'a [A]\n' && base) expect(saved.text).toBe(`a [A]  @${shape}\n`);
      }
    }
  });

  // @verifies SPEC-PAT-037
  it.each(NAMES)('UT-SHP-05 %s に変えて戻すと、形に付いていたものは残らない', (name) => {
    const style = 'rounded=0;whiteSpace=wrap;html=1;';
    const changed = withShape(style, name);
    expect(shapeOf(changed)).toBe(name);
    expect(items(withShape(changed, 'rect'))).toEqual(items(style));
    // 人が付けた色は残す
    const mine = `${style}fillColor=lightblue;strokeColor=#6c8ebf;`;
    const colored = withShape(mine, name);
    expect(shapeOf(colored)).toBe(name);
    expect(items(withShape(colored, 'rect'))).toEqual(items(mine));
  });

  // @verifies SPEC-PAT-037
  it('UT-SHP-06 パレットの開始点をほかの形に変えたら、黒い塗りを持ち越さない', () => {
    const [, style] = PALETTE[0];
    expect(withShape(style, 'rounded')).not.toMatch(/fillColor|strokeColor/);
    const end = items(withShape(style, 'end'));
    expect([end.get('fillColor'), end.get('strokeColor')]).toEqual(['#000000', '#ff0000']);
    const xml = wrap(box('a', 'A', [0, 0, 30, 30], style));
    const card = save(xml, 'a [A] @class {\n  + x\n}\n', 'a [A] @start\n').xml;
    expect(cell(card, 'a').style).not.toMatch(/#000000|#ff0000|=strokeColor/);
  });

  // @verifies SPEC-PAT-037
  it('UT-SHP-07 開始点と終了点に変えたときだけ、中心を保って大きさを合わせる', () => {
    const start = save(ONE, 'a [A] @start\n', 'a [A]\n').xml;
    expect(cell(start, 'a').rect).toEqual({ x: 145, y: 115, width: 30, height: 30 });
    expect(cell(save(start, 'a [A] @rect\n', 'a [A] @start\n').xml, 'a').rect).toEqual(
      cell(ONE, 'a').rect,
    );
    const big = wrap(box('a', '', [0, 0, 50, 50], PALETTE[0][1]));
    expect(cell(save(big, 'a [] @end\n', 'a [] @start\n').xml, 'a').rect.width).toBe(50);
    expect(cell(save(ONE, 'a [A] @package\n', 'a [A]\n').xml, 'a').rect).toEqual(
      cell(ONE, 'a').rect,
    );
  });

  // @verifies SPEC-DSL-009
  it.each([
    ['initial', 'start'],
    ['Final', 'end'],
    ['folder', 'package'],
    ['module', 'component'],
    ['process', 'subprocess'],
    ['predefined_process', 'subprocess'],
    ['paralelogram', 'parallelogram'],
    ['strat', 'start'],
  ])('UT-SHP-08 %s と書くと、%s を示す', (written, shape) => {
    expect(closestShape(written)).toBe(shape);
  });
});
