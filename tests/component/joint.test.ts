import { describe, expect, it } from 'vitest';
import { DrawioFile } from '../../src/core/drawio';
import { extract } from '../../src/core/extract';
import { format } from '../../src/core/formatter';
import { parse } from '../../src/core/parser';
import { patch } from '../../src/core/patch';
import { pull } from '../../src/core/pull';
import { box, SWIMLANE, wrap } from '../fixtures';

// Draw.io のパレットから置いたときの形
const BALL =
  'ellipse;whiteSpace=wrap;html=1;align=center;aspect=fixed;fillColor=none;strokeColor=none;resizable=0;perimeter=centerPerimeter;rotatable=0;allowArrows=0;points=[];outlineConnect=1;';
const LINE = 'rounded=0;orthogonalLoop=1;jettySize=auto;html=1;';
const REQUIRED = `${LINE}endArrow=halfCircle;endFill=0;endSize=6;strokeWidth=1;sketch=0;`;
const PROVIDED = `${LINE}endArrow=oval;endFill=0;sketch=0;sourcePerimeterSpacing=0;targetPerimeterSpacing=0;endSize=10;`;
const half = (id: string, source: string, target: string, style: string, label = '') =>
  `        <mxCell id="${id}" value="${label}" style="${style}" parent="1" source="${source}" target="${target}" edge="1">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>`;
const joint = (id: string, from: string, to: string, x: number) => [
  box(id, '', [x, 150, 10, 10], BALL),
  half(`${id}r`, from, id, REQUIRED),
  half(`${id}p`, to, id, PROVIDED),
];
const NODES = [box('hal', 'HAL', [0, 0]), box('hw', 'HW', [0, 300]), box('lib', 'Lib', [400, 0])];
const ONE = wrap([...NODES, ...joint('j1', 'hal', 'hw', 30)].join('\n'));
const TWO = wrap(
  [...NODES, ...joint('j1', 'hal', 'hw', 30), ...joint('j2', 'hal', 'hw', 90)].join('\n'),
);
const HEAD = 'hal [HAL]\nhw  [HW]\nlib [Lib]\n\n';
const TEXT = `${HEAD}hal -(o- hw\n`;
const RAW = 'hal [HAL]\nhw  [HW]\nlib [Lib]\nj1  []  @ellipse\n\nhal -> j1\nhw -> j1\n';

/** 保存したときと同じ順に、取り込みと反映をする。 */
const save = (xml: string, text: string, base: string) => {
  const pulled = pull(xml, text, base);
  const next = patch(pulled.xml, parse(pulled.text).diagram, parse(pulled.base).diagram);
  const warnings = [...pulled.conflicts, ...next.warnings];
  return { text: pulled.text, xml: next.xml, warnings };
};
const ok = (text: string, xml: string) => ({ text, xml, warnings: [] });
const edgesOf = (text: string) =>
  parse(text)
    .diagram.edges.map((e) => JSON.stringify(e))
    .sort();
const cellsOf = (xml: string) => DrawioFile.parse(xml).cells;

describe('要求・提供インターフェースの接続', () => {
  // @verifies SPEC-DSL-010
  it('UT-JNT-01 -(o- と -o)- を読み書きでき、間違いには波線を出す', () => {
    const text = 'a [A]\nb [B]\n\na -(o- b : IFoo\nb -o)- a\n';
    const { diagram, errors } = parse(text);
    expect(errors).toEqual([]);
    expect(diagram.edges).toEqual([
      { source: 'a', target: 'b', label: 'IFoo', arrow: '-(o-' },
      { source: 'b', target: 'a', label: '', arrow: '-o)-' },
    ]);
    expect(format(diagram)).toBe(text);
    expect(parse('a [A]\nb [B]\na-(o-b').errors).toEqual([]);
    for (const arrow of ['-(o', '-o-', '-)o-', '--(o-', '-(o->']) {
      expect(parse(`a [A]\nb [B]\na ${arrow} b`).errors.length, arrow).toBe(1);
    }
  });

  // @verifies SPEC-EXT-010
  it('UT-JNT-02 図の丸と 2 本の線を 1 行として読み、丸は出さない', () => {
    expect(extract(ONE)).toMatchObject({ text: TEXT, xml: ONE, hidden: 0 });
    expect(extract(TWO).text).toBe(`${TEXT}hal -(o- hw\n`);
    // 線が丸から出る向きでも、ラベルが丸か線のどちらにあってもよい
    const turned = ONE.replace('source="hal" target="j1"', 'source="j1" target="hal"').replace(
      'endArrow=halfCircle;endFill=0;endSize=6',
      'startArrow=halfCircle;endArrow=none',
    );
    expect(extract(turned).text).toBe(TEXT);
    expect(extract(ONE.replace('id="j1" value=""', 'id="j1" value="IFoo"')).text).toContain(
      'hal -(o- hw : IFoo',
    );
    expect(extract(ONE.replace('id="j1p" value=""', 'id="j1p" value="IFoo"')).text).toContain(
      'hal -(o- hw : IFoo',
    );
  });

  // @verifies SPEC-EXT-010
  it('UT-JNT-03 1 行で表せない形は、図形と矢印のまま読む', () => {
    const add = (xml: string) => ONE.replace('      </root>', `${xml}\n      </root>`);
    for (const xml of [
      add(half('x', 'lib', 'j1', REQUIRED)),
      ONE.replace('endArrow=oval', 'endArrow=halfCircle'),
      ONE.replace('endArrow=halfCircle', 'dashed=1;endArrow=halfCircle'),
      ONE.replace('width="10"', 'width="100"'),
      ONE.replace('id="j1p" value=""', 'id="j1p" value="A"').replace(
        'id="j1r" value=""',
        'id="j1r" value="B"',
      ),
    ]) {
      const { text } = extract(xml);
      expect(text).toContain('j1');
      expect(text).not.toContain('(o');
      expect(patch(xml, parse(text).diagram, parse(text).diagram).xml).toBe(xml);
    }
  });

  // @verifies SPEC-PAT-023
  it('UT-JNT-04 向きを変えると、何も動かさずに要求と提供が入れ替わる', () => {
    for (const line of ['hal -o)- hw', 'hw -(o- hal']) {
      const text = `${HEAD}${line}\n`;
      const r = save(ONE, text, TEXT);
      expect(r).toMatchObject({ text, warnings: [] });
      const cells = cellsOf(r.xml);
      expect(cells.get('j1r')?.style).toMatch(/endArrow=oval;.*endSize=10/);
      expect(cells.get('j1p')?.style).toMatch(/endArrow=halfCircle;.*endSize=6/);
      const places = (xml: string) => xml.match(/<mxGeometry[^>]*>|(source|target)="\w+"/g);
      expect(places(r.xml)).toEqual(places(ONE));
      expect(extract(r.xml).text).toBe(`${HEAD}hw -(o- hal\n`);
      // 元に戻せて、書き方だけの違いでは図を変えない
      const back = save(r.xml, TEXT, text);
      expect(extract(back.xml).text).toBe(TEXT);
      expect(save(r.xml, `${HEAD}hw -(o- hal\n`, text).xml).toBe(r.xml);
    }
    expect(save(ONE, `${HEAD}hw -o)- hal\n`, TEXT).xml).toBe(ONE);
  });

  // @verifies SPEC-PAT-023
  it('UT-JNT-05 同じ 2 つを 2 組でつないでいても、書き換えた方だけが入れ替わる', () => {
    const base = `${TEXT}hal -(o- hw\n`;
    for (const [text, changed, kept] of [
      [`${HEAD}hal -o)- hw\nhal -(o- hw\n`, 'j1', 'j2'],
      [`${HEAD}hal -(o- hw\nhal -o)- hw\n`, 'j2', 'j1'],
    ] as const) {
      const r = save(TWO, text, base);
      expect(r).toMatchObject({ text, warnings: [] });
      expect(cellsOf(r.xml).get(`${changed}r`)?.style).toContain('oval');
      expect(cellsOf(r.xml).get(`${kept}r`)?.style).toBe(REQUIRED);
      expect(save(r.xml, text, text)).toEqual(ok(text, r.xml));
    }
  });

  // @verifies SPEC-PAT-023
  it('UT-JNT-06 ラベルとつなぐ相手を、同じ丸のまま変える', () => {
    const named = save(ONE, TEXT.replace('- hw', '- hw : IFoo Bar'), TEXT);
    const ball = cellsOf(named.xml).get('j1');
    expect(ball?.label).toBe('IFoo Bar');
    // 丸は小さいので、ラベルを丸の外に、折り返さずに出す
    expect(ball?.style).toMatch(/(verticalLabelPosition=bottom|labelPosition=right)/);
    expect(ball?.style).toContain('whiteSpace=nowrap');
    expect(ball?.rect).toEqual(cellsOf(ONE).get('j1')?.rect);

    const moved = save(ONE, TEXT.replace('- hw', '- lib'), TEXT);
    expect(moved.warnings).toEqual([]);
    expect(cellsOf(moved.xml).get('j1p')?.ref('source')).toBe('lib');
    expect(cellsOf(moved.xml).get('j1p')?.style).toBe(PROVIDED);
    expect(cellsOf(moved.xml).get('j1')?.rect).toEqual(cellsOf(ONE).get('j1')?.rect);
  });

  // @verifies SPEC-PAT-024
  it('UT-JNT-07 パレットと同じ形で、2 つの図形の間の空いたところに作る', () => {
    const text = `${HEAD}hal -(o- lib\nlib -(o- hal : IFoo\nhw -> lib\n`;
    const r = save(wrap(NODES.join('\n')), text, HEAD);
    expect(r).toMatchObject({ text, warnings: [] });
    const file = DrawioFile.parse(r.xml);
    const all = [...file.cells.values()];
    const balls = all.filter((c) => c.isVertex && c.rect.width === 10);
    expect(balls).toHaveLength(2);
    expect(balls[0]?.style).toBe(BALL);
    for (const ball of balls) {
      expect(ball.rect.x).toBeGreaterThan(120);
      expect(ball.rect.x).toBeLessThan(390);
      const styles = all.filter((c) => c.ref('target') === ball.id).map((c) => c.style);
      expect(styles).toEqual([REQUIRED, PROVIDED]);
    }
    const [a, b] = balls.map((c) => c.rect.y) as [number, number];
    expect(Math.abs(a - b)).toBeGreaterThanOrEqual(20);
    expect(edgesOf(extract(r.xml).text)).toEqual(edgesOf(text));
    // 何もないところから作るときも同じ
    const fresh = patch('', parse(text).diagram);
    expect(edgesOf(extract(fresh.xml).text)).toEqual(edgesOf(text));
    // ほかのグループの枠はまたぎ、まっすぐ引く
    const frame = [
      box('g', 'G', [180, -60, 200, 180], SWIMLANE),
      box('in', 'In', [200, 70, 60, 40], undefined, 'g'),
    ];
    const framed = wrap([...NODES, ...frame].join('\n'));
    const seen = extract(framed).text;
    const across = save(framed, `${seen}hw -(o- lib\n`, seen);
    expect(across.warnings).toEqual([]);
    const halves = [...cellsOf(across.xml).values()].filter((c) => c.isEdge);
    expect(halves.map((c) => [c.style, c.points])).toEqual([
      [REQUIRED, []],
      [PROVIDED, []],
    ]);
    // 間に図形があれば、その上に置かない
    const wall = wrap([...NODES, box('w', 'W', [200, -20, 100, 100])].join('\n'));
    const base = extract(wall).text;
    const made = save(wall, `${base}hal -(o- lib\n`, base).xml;
    const ball = [...cellsOf(made).values()].find((c) => c.rect.width === 10)?.rect as {
      x: number;
      y: number;
    };
    expect(ball.x + 10 < 200 || ball.x > 300 || ball.y + 10 < -20 || ball.y > 80).toBe(true);
  });

  // @verifies SPEC-PAT-024
  it('UT-JNT-08 行か図形を消すか、ふつうの矢印に変えると、丸と 2 本の線が消える', () => {
    const left = (xml: string) => [...cellsOf(xml).keys()].filter((id) => id.startsWith('j'));
    expect(left(save(ONE, HEAD, TEXT).xml)).toEqual([]);
    expect(left(save(ONE, 'hal [HAL]\nlib [Lib]\n', TEXT).xml)).toEqual([]);
    const plain = save(ONE, `${HEAD}hal -> hw\n`, TEXT);
    expect(left(plain.xml)).toEqual([]);
    expect(extract(plain.xml).text).toBe(`${HEAD}hal -> hw\n`);
    const again = save(plain.xml, TEXT, `${HEAD}hal -> hw\n`);
    expect(extract(again.xml).text).toBe(TEXT);
    // 前回が分からないときは消さない
    expect(patch(ONE, parse(HEAD).diagram).xml).toBe(ONE);
  });

  // @verifies SPEC-DSL-010 SPEC-PUL-001
  it('UT-JNT-09 図での変更を、-o)- と書いた行にも体裁を残して取り込む', () => {
    const text = `${HEAD}# 接続\nhw  -o)-  hal\n`;
    const named = ONE.replace('id="j1" value=""', 'id="j1" value="IFoo"');
    expect(save(named, text, text)).toEqual(
      ok(text.replace('-o)-  hal', '-o)-  hal : IFoo'), named),
    );
    const moved = ONE.replace('source="hw"', 'source="lib"');
    expect(save(moved, text, text).text).toBe(text.replace('hw  -o)-', 'lib  -o)-'));
    const turned = ONE.replace('halfCircle', 'X')
      .replace('oval', 'halfCircle')
      .replace('X', 'oval');
    expect(extract(save(turned, text, text).xml).text).toBe(`${HEAD}hw -(o- hal\n`);
    expect(parse(save(turned, text, text).text).diagram.edges[0]).toMatchObject({
      source: 'hal',
      target: 'hw',
      arrow: '-o)-',
    });
    expect(save(wrap(NODES.join('\n')), text, text).text).toBe(`${HEAD}# 接続\n`);
    expect(save(TWO, TEXT, TEXT).text).toBe(`${TEXT}hal -(o- hw\n`);
    const plain = wrap([...NODES, half('e', 'hal', 'hw', LINE)].join('\n'));
    expect(save(plain, text, text).text).toBe(text.replace('-o)-', '<-'));
  });

  // @verifies SPEC-PAT-025
  it('UT-JNT-10 丸を図形として書いた前からのテキストも使え、-(o- に書き直せる', () => {
    expect(save(ONE, RAW, RAW)).toEqual(ok(RAW, ONE));
    expect(patch(ONE, parse(RAW).diagram)).toMatchObject({ xml: ONE, warnings: [] });
    // 書き直す・戻す
    expect(save(ONE, TEXT, RAW)).toEqual(ok(TEXT, ONE));
    expect(save(ONE, RAW, TEXT)).toEqual(ok(RAW, ONE));
    // 前からの書き方のまま、片方だけを書き直す
    const both =
      RAW.replace('j1  []  @ellipse\n', 'j1  []  @ellipse\nj2  []  @ellipse\n') +
      'hal -> j2\nhw -> j2\n';
    expect(save(TWO, both, both)).toEqual(ok(both, TWO));
    const mixed = `${RAW}hal -(o- hw\n`;
    expect(save(TWO, mixed, both)).toEqual(ok(mixed, TWO));
    expect(save(TWO, mixed, mixed)).toEqual(ok(mixed, TWO));
    // 前からの書き方でも、消せば消える
    expect([...cellsOf(save(ONE, HEAD, RAW).xml).keys()]).toEqual(['0', '1', 'hal', 'hw', 'lib']);
  });

  // @verifies SPEC-PAT-025
  it('UT-JNT-11 隠れている丸の id を新しいノードに使っても、取り違えない', () => {
    const text = `${TEXT.replace('lib [Lib]\n', 'lib [Lib]\nj1 [New]\n')}`;
    const r = save(ONE, text, TEXT);
    expect(r.xml).toBe(ONE);
    expect(r.text).toBe(text);
    expect(r.warnings).toHaveLength(1);
    expect(save(r.xml, text, text).xml).toBe(ONE);
  });
});
