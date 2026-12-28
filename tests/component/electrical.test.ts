import { describe, expect, it } from 'vitest';
import { DrawioFile } from '../../src/core/drawio';
import { ELECTRICAL_ICONS } from '../../src/core/electrical';
import { extract } from '../../src/core/extract';
import { closestShape, resolveShape } from '../../src/core/icons';
import { parse } from '../../src/core/parser';
import { patch } from '../../src/core/patch';
import { pull } from '../../src/core/pull';
import { newNodeStyle, shapeOf, styleValue } from '../../src/core/style';
import { box, wrap } from '../fixtures';

const LOOK =
  'html=1;shadow=0;dashed=0;align=center;verticalLabelPosition=bottom;verticalAlign=top;';
const symbol = (shape: string, rest = '') => `${LOOK}shape=mxgraph.electrical.${shape};${rest}`;
const RESISTOR = symbol('resistors.resistor_1', 'pointerEvents=1;');
const DIODE = symbol('diodes.diode', 'pointerEvents=1;fillColor=strokeColor;');

const read = (text: string) => {
  const result = parse(text);
  expect(result.errors, text).toEqual([]);
  return result.diagram;
};
const save = (xml: string, next: string, base?: string) =>
  patch(xml, read(next), base === undefined ? undefined : read(base)).xml;
const cell = (xml: string, id: string) => {
  const found = DrawioFile.parse(xml).cells.get(id);
  if (!found) throw new Error(`${id} がない`);
  return found;
};
const one = (style: string, size?: { width: number; height: number }) => {
  const file = DrawioFile.parse(wrap(box('r', 'R', [100, 100], style)));
  const found = file.cells.get('r');
  if (found && size) found.rect = { ...found.rect, ...size };
  return file.serialize();
};

describe('電気記号', () => {
  // @verifies SPEC-DSL-026 SPEC-EXT-025
  it('UT-ELC-01 どの記号の名前も重ならず、作った図から同じ名前で読める', () => {
    expect(ELECTRICAL_ICONS.length).toBeGreaterThan(400);
    expect(new Set(ELECTRICAL_ICONS.map((i) => i.name)).size).toBe(ELECTRICAL_ICONS.length);
    for (const { name } of ELECTRICAL_ICONS) {
      expect(name).toMatch(/^electrical\.[a-z0-9]+(_[a-z0-9]+)*$/);
      expect(resolveShape(name)).toBe(name);
      expect(shapeOf(newNodeStyle(name)), name).toBe(name);
    }
  });

  // @verifies SPEC-EXT-025
  it.each([
    ['resistors.resistor_1', '', 'resistor_1'],
    ['logic_gates.logic_gate', 'operation=and;', 'and'],
    ['logic_gates.logic_gate', 'operation=or;negating=1;negSize=0.15;', 'nor'],
    ['logic_gates.logic_gate', 'operation=xor;negating=0;numInputs=3;', 'xor'],
    ['electro-mechanical.singleSwitch', 'elSwitchState=on;', 'single_switch_on'],
    ['electro-mechanical.singleSwitch', 'elSwitchState=off;', 'single_switch_off'],
    ['electro-mechanical.limitSwitch', 'elSwitchState=off;', 'limit_switch_no'],
    [
      'electro-mechanical.selectorSwitch3Position2',
      'elSwitchState=3;',
      'selector_switch_3_position',
    ],
    ['signal_sources.source', 'elSignalType=ac;', 'source_ac'],
    ['signal_sources.source', 'elSignalType=dc2;elSourceType=dependent;', 'dependent_source_dc2'],
    ['signal_sources.source', 'elSignalType=none;elSourceType=dependent;', 'dependent_source'],
    ['abstract.mux2', 'operation=demux;', 'demux'],
    ['abstract.mux2', '', 'mux'],
    ['diodes.diode', '', 'diode'],
    ['thermionic_devices.diode', '', 'tube_diode'],
  ])('UT-ELC-02 %s（%s）を %s と読む', (shape, setting, name) => {
    expect(extract(one(symbol(shape, setting))).text).toBe(`r [R]  @electrical.${name}\n`);
  });

  // @verifies SPEC-EXT-025
  it.each([
    ['知らない絵', symbol('resistors.not_yet_known')],
    ['知らない設定', symbol('electro-mechanical.singleSwitch', 'elSwitchState=half;')],
    ['設定のないスイッチ', symbol('electro-mechanical.singleSwitch')],
  ])('UT-ELC-03 %sには名前を付けない', (_, style) => {
    expect(extract(one(style)).text).toBe('r [R]\n');
  });

  // @verifies SPEC-PAT-052
  it('UT-ELC-04 記号を、パレットと同じ絵と大きさで作り、ラベルを下に出す', () => {
    const xml = save('', 'r [R1] @electrical.resistor\ng [U1] @electrical.nand\nr -- g');
    const r = cell(xml, 'r');
    expect(r.rect).toMatchObject({ width: 100, height: 20 });
    expect(styleValue(r.style, 'shape')).toBe('mxgraph.electrical.resistors.resistor_1');
    expect(styleValue(r.style, 'verticalLabelPosition')).toBe('bottom');
    expect(styleValue(r.style, 'whiteSpace')).toBeUndefined();
    const g = cell(xml, 'g');
    expect(g.rect).toMatchObject({ width: 100, height: 60 });
    expect(styleValue(g.style, 'operation')).toBe('and');
    expect(styleValue(g.style, 'negating')).toBe('1');
    expect(extract(xml).text).toContain('r [R1]  @electrical.resistor_1');
  });

  // @verifies SPEC-EXT-025 SPEC-PAT-052
  it('UT-ELC-05 前の版のテキストには名前だけが付き、図は変わらない', () => {
    const xml = one(RESISTOR, { width: 60, height: 12 });
    const pulled = pull(xml, 'r [R]\n', 'r [R]\n');
    expect(pulled.text).toBe('r [R]  @electrical.resistor_1\n');
    expect(cell(save(xml, 'r [R]', 'r [R]'), 'r').style).toBe(RESISTOR);
    const renamed = cell(save(xml, pulled.text.replace('[R]', '[R2]'), pulled.text), 'r');
    expect(renamed.style).toBe(RESISTOR);
    expect(renamed.rect).toMatchObject({ width: 60, height: 12 });
  });

  // @verifies SPEC-PAT-052
  it('UT-ELC-06 スイッチや論理記号を変えても、前の設定を残さない', () => {
    const nand = save('', 'r [R] @electrical.nand');
    const or = cell(save(nand, 'r [R] @electrical.or', 'r [R] @electrical.nand'), 'r');
    expect(styleValue(or.style, 'negating')).toBeUndefined();
    expect(shapeOf(or.style)).toBe('electrical.or');
    const off = one(symbol('electro-mechanical.singleSwitch', 'elSwitchState=off;'));
    const on = save(off, 'r [R] @electrical.single_switch_on', extract(off).text);
    expect(extract(on).text).toBe('r [R]  @electrical.single_switch_on\n');
    const plain = cell(save(nand, 'r [R] @rounded', 'r [R] @electrical.nand'), 'r');
    for (const key of ['shape', 'operation', 'negating', 'negSize', 'verticalLabelPosition']) {
      expect(styleValue(plain.style, key), key).toBeUndefined();
    }
    expect(styleValue(plain.style, 'whiteSpace')).toBe('wrap');
  });

  // @verifies SPEC-PAT-052
  it('UT-ELC-07 縦に向けた記号は、ほかの記号に変えても縦のまま残す', () => {
    const xml = one(`${RESISTOR}direction=south;`, { width: 20, height: 100 });
    const text = extract(xml).text;
    const to = (shape: string) => cell(save(xml, `r [R] @${shape}`, text), 'r');
    const capacitor = to('electrical.potentiometer_1');
    expect(styleValue(capacitor.style, 'direction')).toBe('south');
    expect(capacitor.rect.height).toBeGreaterThan(capacitor.rect.width);
    expect(capacitor.rect.x + capacitor.rect.width / 2).toBeCloseTo(110, 0);
    const plain = to('rounded');
    expect(styleValue(plain.style, 'direction')).toBeUndefined();
    expect(plain.rect.width).toBeGreaterThan(plain.rect.height);
    // 向きが記号の一部のもの
    const fixed = ELECTRICAL_ICONS.find((i) => i.style.includes('direction=north'));
    const own = to(fixed?.name ?? '');
    expect(own.rect).toMatchObject({ width: fixed?.width, height: fixed?.height });
  });

  // @verifies SPEC-EXT-025 SPEC-PAT-052
  it('UT-ELC-08 記号にも色を付けられ、消すと元の塗りに戻る', () => {
    expect(extract(one(`${RESISTOR}fillColor=#f8cecc;`)).text).toBe(
      'r [R]  @electrical.resistor_1 @fill(red)\n',
    );
    const xml = one(DIODE);
    const plain = 'r [R]  @electrical.diode\n';
    const red = 'r [R]  @electrical.diode @fill(red)\n';
    expect(extract(xml).text).toBe(plain);
    const painted = save(xml, red, plain);
    expect(styleValue(cell(painted, 'r').style, 'fillColor')).toBe('#f8cecc');
    expect(extract(painted).text).toBe(red);
    const back = cell(save(painted, plain, red), 'r');
    expect(styleValue(back.style, 'fillColor')).toBe('strokeColor');
    expect(styleValue(back.style, 'strokeColor')).toBeUndefined();
  });

  // @verifies SPEC-DSL-026
  it.each([
    ['electrical.resistor', 'electrical.resistor_1'],
    ['Electrical.Resistor-2', 'electrical.resistor_2'],
    ['electrical.npn', 'electrical.npn_transistor_1'],
    ['electrical.opamp', 'electrical.operational_amp_1'],
    ['electrical.not', 'electrical.inverter'],
  ])('UT-ELC-09 %s を %s と読む', (written, name) => {
    expect(resolveShape(written)).toBe(name);
  });

  // @verifies SPEC-DSL-009
  it.each([
    ['resistor', 'electrical.resistor_1'],
    ['nand', 'electrical.nand'],
    ['electrical.resister_1', 'electrical.resistor_1'],
    ['electrical.registor', 'electrical.resistor_1'],
  ])('UT-ELC-10 書き間違い %s には %s を示す', (written, name) => {
    expect(resolveShape(written)).toBeUndefined();
    expect(closestShape(written)).toBe(name);
  });
});
