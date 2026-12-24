import { describe, expect, it } from 'vitest';
import { DrawioFile } from '../../src/core/drawio';
import { extract } from '../../src/core/extract';
import { patchBook } from '../../src/core/pages';
import { hits } from '../../src/core/router';
import { drawnLines } from '../../src/core/wiring';
import { box, line, SWIMLANE, wrap } from '../fixtures';

const ARROW = 'edgeStyle=orthogonalEdgeStyle;html=1;';
const plain = (id: string, from: string, to: string) =>
  line(id, from, to, '', ARROW).replace(/<Array[\s\S]*<\/Array>/, '');
const LAYER = '        <mxCell id="1" parent="0" />';
const SHORT = 'c [C] @class {\n  + a\n}\n';
const TALL = 'c [C] @class {\n  + a\n  + b\n  + c\n  + d\n}\n';

/** クラス c（高さ 52）と、ほかの図形のある図。 */
function figure(others: string[], at: [number, number] = [100, 100], parent = '1'): string {
  const made = patchBook('', SHORT).xml.split(LAYER)[1]?.split('      </root>')[0] as string;
  const [x, y] = at;
  const card = made
    .replace(/x="\d+" y="\d+"/, `x="${x}" y="${y}"`)
    .replace(/(id="c"[^>]*) parent="1"/, `$1 parent="${parent}"`);
  return wrap([...others, card.trimEnd()].join('\n'));
}
/** クラスに 3 行（78）足す。 */
function grow(xml: string, isPushing = true) {
  const base = extract(xml).text;
  const text = base.replace(
    /( *)\+ a\n/,
    (row, indent) => `${row}${indent}+ b\n${indent}+ c\n${indent}+ d\n`,
  );
  const result = patchBook(xml, text, base, isPushing);
  expect(result.warnings).toEqual([]);
  expect(extract(result.xml).text).toBe(text);
  return result;
}
const at = (xml: string, id: string) => {
  const cell = DrawioFile.parse(xml).cells.get(id);
  if (!cell) throw new Error(id);
  return cell.rect;
};

describe('伸びたクラスや表の下を空ける', () => {
  // @verifies SPEC-PAT-039
  it('UT-PSH-01 重なるようになった図形だけを、続けて下にずらす', () => {
    const xml = figure([
      box('near', 'N', [100, 170]),
      box('next', 'X', [150, 240]),
      box('far', 'F', [100, 600]),
      box('side', 'S', [400, 170]),
      box('above', 'A', [100, 20]),
    ]);
    const bottom = at(grow(xml).xml, 'c').y + at(grow(xml).xml, 'c').height;
    const r = grow(xml);
    expect(r.pushed).toBe(2);
    // もとの間隔（18 と 10）を保つ
    expect(at(r.xml, 'near').y).toBe(bottom + 18);
    expect(at(r.xml, 'next').y).toBe(bottom + 18 + 60 + 10);
    for (const id of ['far', 'side', 'above']) expect(at(r.xml, id)).toEqual(at(xml, id));
  });

  // @verifies SPEC-PAT-039
  it('UT-PSH-02 もともと重なっていた図形と、重ならない伸び方では動かさない', () => {
    const over = figure([box('badge', 'B', [110, 140, 40, 40])]);
    expect(grow(over).pushed).toBe(0);
    expect(at(grow(over).xml, 'badge')).toEqual(at(over, 'badge'));
    const apart = figure([box('low', 'L', [100, 240])]);
    expect(grow(apart).pushed).toBe(0);
    expect(at(grow(apart).xml, 'low')).toEqual(at(apart, 'low'));
  });

  // @verifies SPEC-PAT-039
  it('UT-PSH-03 頼まれなければ動かさず、行を消しても戻さない', () => {
    const xml = figure([box('near', 'N', [100, 170])]);
    const off = grow(xml, false);
    expect(off.pushed).toBe(0);
    expect(at(off.xml, 'near')).toEqual(at(xml, 'near'));
    const pushed = grow(xml).xml;
    const text = extract(pushed).text;
    const less = patchBook(pushed, text.replace('  + d\n', ''), text, true);
    expect(less.pushed).toBe(0);
    expect(at(less.xml, 'near')).toEqual(at(pushed, 'near'));
  });

  // @verifies SPEC-PAT-039
  it('UT-PSH-04 グループからはみ出したら枠を広げ、外側の図形もずらす', () => {
    const others = [
      box('g', 'G', [50, 50, 300, 200], SWIMLANE),
      box('in', 'I', [20, 120], 'html=1;', 'g'),
      box('out', 'O', [60, 260]),
      box('right', 'R', [500, 260]),
    ];
    const xml = figure(others, [20, 50], 'g');
    const r = grow(xml);
    const [g, inner] = [at(r.xml, 'g'), at(r.xml, 'in')];
    expect(inner.y).toBeGreaterThan(120);
    // 下の余白 20 を保つ
    expect(g.height).toBe(inner.y + inner.height + 20);
    expect(at(r.xml, 'out').y).toBe(g.y + g.height + 10);
    expect(at(r.xml, 'right')).toEqual(at(xml, 'right'));
    expect(r.pushed).toBe(2);
  });

  // @verifies SPEC-PAT-039
  it('UT-PSH-05 上に載せた図形を連れて動き、鍵をかけた図形は動かさない', () => {
    const xml = figure([
      box('back', '', [90, 170, 200, 100]),
      box('on', 'On', [100, 190, 50, 30]),
      box('stay', 'S', [300, 170, 50, 30]),
    ]);
    const r = grow(xml);
    const by = at(r.xml, 'back').y - 170;
    expect(by).toBeGreaterThan(0);
    expect(at(r.xml, 'on').y).toBe(190 + by);
    expect(at(r.xml, 'stay').y).toBe(170);
    const locked = figure([box('near', 'N', [100, 170], 'html=1;locked=1;')]);
    expect(grow(locked).pushed).toBe(0);
  });

  // @verifies SPEC-PAT-039
  it('UT-PSH-06 ずらした図形につながる矢印が、図形の上を通らない', () => {
    const xml = figure([
      box('near', 'N', [100, 170]),
      box('wall', 'W', [300, 250, 60, 120]),
      box('goal', 'G', [500, 170]),
      box('away', 'A', [500, 500]),
      plain('e1', 'near', 'goal'),
      plain('e2', 'goal', 'away'),
    ]);
    const r = grow(xml);
    const file = DrawioFile.parse(r.xml);
    const lines = drawnLines(file);
    const e1 = lines.get(file.cells.get('e1') as never) as { x: number; y: number }[];
    for (const id of ['wall', 'c']) expect(hits(e1, at(r.xml, id)), id).toBe(false);
    expect(file.cells.get('e2')?.points).toEqual([]);
  });

  // @verifies SPEC-PAT-039
  it('UT-PSH-07 両端が一緒に下がった矢印は、折れ点も一緒に下がる', () => {
    const xml = figure([
      box('near', 'N', [100, 170, 50, 30]),
      box('mate', 'M', [170, 170, 50, 30]),
      line('e1', 'near', 'mate'),
    ]);
    const r = grow(xml);
    const by = at(r.xml, 'near').y - 170;
    expect(at(r.xml, 'mate').y).toBe(170 + by);
    expect(DrawioFile.parse(r.xml).cells.get('e1')?.points).toEqual([{ x: 300, y: 200 + by }]);
  });

  // @verifies SPEC-PAT-039
  it('UT-PSH-10 両端が一緒に下がったインターフェースの接続は、丸も一緒に下がる', () => {
    const xml = figure([box('a', 'A', [60, 170, 80, 30]), box('b', 'B', [200, 170, 80, 30])]);
    const base = extract(xml).text;
    expect(base).toContain('a [A]');
    const joined = patchBook(xml, `${base}\na -(o- b\n`, base).xml;
    const ball = [...DrawioFile.parse(joined).cells.values()].find((c) => c.rect.width === 10);
    const r = grow(joined);
    const by = at(r.xml, 'a').y - 170;
    expect(by).toBeGreaterThan(0);
    expect(at(r.xml, 'b').y).toBe(170 + by);
    expect(at(r.xml, ball?.id as string).y).toBe((ball?.rect.y as number) + by);
  });

  // @verifies SPEC-PAT-039
  it('UT-PSH-08 表に列を足したときも同じ', () => {
    const table = 't [T] @table {\n  PK id\n}\nu [U]\n';
    const made = patchBook('', table).xml;
    const t = at(made, 't');
    const below = made.replace(
      /(id="u"[^>]*><mxGeometry[^>]*?) x="\d+" y="\d+"/,
      `$1 x="${t.x}" y="${t.y + t.height + 5}"`,
    );
    expect(at(below, 'u').y).toBe(t.y + t.height + 5);
    const longer = table.replace('  PK id\n', '  PK id\n  name\n');
    const r = patchBook(below, longer, table, true);
    expect(r.pushed).toBe(1);
    expect(at(r.xml, 'u').y).toBe(at(r.xml, 't').y + at(r.xml, 't').height + 5);
  });

  // @verifies SPEC-PAT-039
  it('UT-PSH-09 ページごとに数え、ほかのページは変えない', () => {
    const base = `=== One\n${SHORT}n [N]\n\n=== Two\n${SHORT}n [N]\n`;
    const made = patchBook('', base).xml.replace(
      /(id="n"[^>]*><mxGeometry[^>]*?) x="\d+" y="\d+"/g,
      '$1 x="40" y="100"',
    );
    const r = patchBook(made, base.replace(SHORT, TALL), base, true);
    expect(r.pushed).toBe(1);
    const second = (xml: string) => xml.slice(xml.indexOf('name="Two"'));
    expect(second(r.xml)).toBe(second(made));
  });
});
