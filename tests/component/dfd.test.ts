import { describe, expect, it } from 'vitest';
import { DrawioFile } from '../../src/core/drawio';
import { extract } from '../../src/core/extract';
import { closestShape, resolveShape } from '../../src/core/icons';
import { parse } from '../../src/core/parser';
import { patch } from '../../src/core/patch';
import { pull } from '../../src/core/pull';
import { shapeOf, withShape } from '../../src/core/style';
import { box, line, wrap } from '../fixtures';

const DFD = 'html=1;dashed=0;whiteSpace=wrap;';
const ENTITY = `${DFD}shape=mxgraph.dfd.externalEntity`;
/** Draw.io のパレットから置いたときのスタイルと大きさ。 */
const PALETTE = [
  ['dfd.store', `${DFD}shape=partialRectangle;right=0;left=0;`, 100, 30],
  ['dfd.open_store', `${DFD}shape=partialRectangle;right=0;`, 100, 30],
  [
    'dfd.store_id',
    `${DFD}shape=mxgraph.dfd.dataStoreID;align=left;spacingLeft=3;points=[[0,0],[0.5,0],[1,0],[0,0.5],[1,0.5],[0,1],[0.5,1],[1,1]];`,
    100,
    30,
  ],
  ['dfd.external', ENTITY, 100, 100],
  ['dfd.start', `${DFD}shape=mxgraph.dfd.start`, 80, 30],
  ['dfd.archive', `${DFD}shape=mxgraph.dfd.archive`, 60, 60],
  ['dfd.check', `${DFD}shape=mxgraph.dfd.check2`, 100, 50],
  ['dfd.loop', `${DFD}shape=mxgraph.dfd.loop`, 80, 30],
  ['triangle', 'triangle;whiteSpace=wrap;html=1;shapeInside=1;', 60, 80],
  ['manual_input', 'shape=manualInput;boundedLbl=1;whiteSpace=wrap;html=1;', 80, 80],
  ['double_ellipse', 'ellipse;shape=doubleEllipse;whiteSpace=wrap;html=1;', 100, 60],
] as const;
const NAMES = PALETTE.map(([name]) => name);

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
const cells = (xml: string) => DrawioFile.parse(xml).cells;
const badges = (xml: string, id = 'a') =>
  DrawioFile.parse(xml)
    .children(id)
    .map((c) => c.label);
const items = (style: string) =>
  new Map(
    style.split(';').map((s): [string, string | undefined] => {
      const [key = '', value] = s.split('=');
      return [key, value];
    }),
  );

/** パレットの外部実体と同じ、番号の欄。 */
const badge = (label: string, parent = 'a') =>
  `<mxCell id="${parent}-no" value="${label}" style="autosize=1;part=1;resizable=0;strokeColor=inherit;fillColor=inherit;gradientColor=inherit;" parent="${parent}" vertex="1"><mxGeometry width="20" height="20" relative="1" as="geometry"><mxPoint x="15" y="15" as="offset" /></mxGeometry></mxCell>`;
const entity = (label = 'E1') =>
  wrap([box('a', 'Customer', [0, 0, 100, 100], ENTITY), badge(label)].join('\n'));
const TEXT = 'a [Customer]  @dfd.external\n';

describe('データフロー図の形', () => {
  // @verifies SPEC-EXT-024
  it.each(PALETTE)('UT-DFD-01 パレットから置いた %s を、名前で読む', (shape, style, w, h) => {
    expect(extract(wrap(box('a', 'A', [0, 0, w, h], style))).text).toBe(`a [A]  @${shape}\n`);
  });

  // @verifies SPEC-EXT-024
  it.each([
    'connectable=0;fillColor=none;top=0;left=0;bottom=0;right=0;',
    'left=0;right=0;top=0;',
    'top=1;align=left;',
    'top=0;bottom=0;',
    'right=0;strokeColor=none;',
  ])('UT-DFD-02 辺の欠けたほかの四角（%s）は、データストアとして読まない', (rest) => {
    expect(shapeOf(`shape=partialRectangle;html=1;${rest}`)).toBeUndefined();
  });

  // @verifies SPEC-PAT-051
  it('UT-DFD-03 テキストから、パレットと同じ形で作る', () => {
    const text = `${NAMES.map((name, i) => `n${i} [N${i}]  @${name}`).join('\n')}\n`;
    const { xml } = save(wrap(''), text);
    expect(extract(xml).text.replace(/ +/g, ' ')).toBe(text.replace(/ +/g, ' '));
    PALETTE.forEach(([name, style], i) => {
      const made = items(cells(xml).get(`n${i}`)?.style ?? '');
      for (const [key, value] of items(style)) {
        if (key !== 'dashed') expect(made.get(key), `${name} ${key}`).toBe(value);
      }
    });
    const made = cells(xml).get(`n${NAMES.indexOf('dfd.external')}-part-1`);
    const palette = cells(entity('Id')).get('a-no');
    expect(made?.style).toBe(palette?.style);
    expect([made?.label, made?.isRelative]).toEqual(['Id', true]);
    expect(xml).toMatch(/<mxPoint x="15" y="15" as="offset"\s*\/>/);
  });

  // @verifies SPEC-EXT-024
  it.each(PALETTE)('UT-DFD-04 前の版のテキストには名前を足すだけで、%s の図は変えない', (...p) => {
    const [shape, style, w, h] = p;
    const xml = wrap(box('a', 'A', [0, 0, w, h], style));
    const saved = save(xml, 'a [A]\n', 'a [A]\n');
    expect(saved).toEqual({ text: `a [A]  @${shape}\n`, xml });
    expect(save(xml, 'a [A]\n').xml).toBe(xml);
  });

  // @verifies SPEC-PAT-051
  it.each(NAMES)('UT-DFD-05 %s に変えて戻すと、形に付いていたものは残らない', (name) => {
    const style = 'rounded=0;whiteSpace=wrap;html=1;fillColor=#dae8fc;';
    const changed = withShape(style, name);
    expect(shapeOf(changed)).toBe(name);
    expect(items(withShape(changed, 'rect'))).toEqual(items(style));
  });

  // @verifies SPEC-PAT-051
  it('UT-DFD-06 三角形の向きは、ほかの形に持ち越さない', () => {
    const down = 'triangle;whiteSpace=wrap;html=1;direction=south;';
    expect(withShape(down, 'cylinder')).not.toContain('direction');
    expect(withShape('shape=document;direction=south;', 'note')).toContain('direction=south');
  });

  // @verifies SPEC-EXT-024
  it('UT-DFD-07 外部実体の番号はテキストに出さず、書き換えてあれば隠れたものに数える', () => {
    expect(extract(entity('Id'))).toMatchObject({ text: TEXT, hidden: 0 });
    expect(extract(entity('E1'))).toMatchObject({ text: TEXT, hidden: 1 });
    // 番号の欄に矢印がつながっていれば、矢印を書けるように図形として出す
    const linked = entity().replace('</root>', `${line('e', 'b', 'a-no')}${box('b', 'B')}</root>`);
    expect(extract(linked).text).toContain('b -> a-no');
  });

  // @verifies SPEC-PAT-051
  it('UT-DFD-08 名前・色・矢印・折りたたみを変えても、外部実体の番号は残る', () => {
    const next = 'a [Client]  @dfd.external @fill(red) @collapsed\nb [B]\n\na -> b\n';
    const { xml } = save(entity(), next, TEXT);
    expect(badges(xml)).toEqual(['E1']);
    expect(cells(xml).get('a')?.rect).toMatchObject({ width: 100, height: 100 });
    expect(extract(xml).text.replace(/ +/g, ' ')).toBe(next.replace(/ +/g, ' '));
  });

  // @verifies SPEC-PAT-051
  it('UT-DFD-09 番号の欄を、形と一緒に付け外しする', () => {
    for (const shape of ['rect', 'cylinder', 'dfd.store', 'class {\n  + x\n}']) {
      const { xml } = save(entity(), `a [Customer]  @${shape}\n`, TEXT);
      expect(badges(xml), shape).not.toContain('E1');
      expect(extract(xml).hidden, shape).toBe(0);
    }
    const plain = wrap(box('a', 'Customer'));
    expect(badges(save(plain, TEXT, 'a [Customer]\n').xml)).toEqual(['Id']);
    const copied = save(entity(), `${TEXT}b [B]  @like(a)\n`, TEXT).xml;
    expect(badges(copied, 'b')).toEqual(['Id']);
    expect(shapeOf(cells(copied).get('b')?.style ?? '')).toBe('dfd.external');
    const mixed = entity().replace('</root>', `${box('b', 'B')}</root>`);
    const both = `${TEXT}b [B]\n`;
    const back = save(mixed, 'a [Customer]  @like(b)\nb [B]\n', both).xml;
    expect(badges(back)).toEqual([]);
  });

  // @verifies SPEC-EXT-024
  it('UT-DFD-10 前の版のテキストに書いてある番号の欄は、そのまま残す', () => {
    const old = 'group a [Customer] {\n  a-no [E1]\n}\n';
    expect(save(entity(), old, old)).toEqual({ text: old, xml: entity() });
    const renamed = save(entity(), old.replace('E1', 'E2'), old);
    expect(badges(renamed.xml)).toEqual(['E2']);
  });

  // @verifies SPEC-DSL-009
  it.each([
    ['data_store', 'dfd.store'],
    ['dfd.datastore', 'dfd.store'],
    ['external_entity', 'dfd.external'],
    ['dfd.entity', 'dfd.external'],
    ['dfd.stor', 'dfd.store'],
    ['doublecircle', 'double_ellipse'],
    ['manualinput', 'manual_input'],
  ])('UT-DFD-11 %s と書くと、%s を示す', (written, shape) => {
    expect(closestShape(written)).toBe(shape);
    expect(resolveShape('dfd.Open-Store')).toBe('dfd.open_store');
  });
});
