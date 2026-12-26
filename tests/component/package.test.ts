import { describe, expect, it } from 'vitest';
import { DrawioFile } from '../../src/core/drawio';
import { extract } from '../../src/core/extract';
import { format } from '../../src/core/formatter';
import { parse } from '../../src/core/parser';
import { patch } from '../../src/core/patch';
import { pull } from '../../src/core/pull';
import { box, line, wrap } from '../fixtures';

const TEXT = `group sales [販売] @package {
  Order [注文]
  Item  [明細]
}

Order -> Item
`;
/** UML 2.5 のパレットにある、中身の入るパッケージ。 */
const PALETTE =
  'shape=folder;fontStyle=1;tabWidth=110;tabHeight=30;tabPosition=left;html=1;boundedLbl=1;labelInHeader=1;container=1;collapsible=0;recursiveResize=0;whiteSpace=wrap;';
/** 前からある UML のパレットのパッケージ。名前は真ん中に出る。 */
const OLD =
  'shape=folder;fontStyle=1;spacingTop=10;tabWidth=40;tabHeight=14;tabPosition=left;html=1;whiteSpace=wrap;fillColor=lightblue;';
const drawn = (style: string) =>
  wrap(
    [
      box('sales', '販売', [100, 100, 400, 200], style),
      box('Order', '注文', [30, 60, 120, 60], 'fillColor=crimson;', 'sales'),
      box('Item', '明細', [250, 60, 120, 60], '', 'sales'),
      line('e', 'Order', 'Item'),
    ].join('\n'),
  );

const diagram = (text: string) => {
  const result = parse(text);
  expect(result.errors, text).toEqual([]);
  return result.diagram;
};
const save = (xml: string, next: string, base?: string) => {
  const pulled = pull(xml, next, base);
  const made = patch(pulled.xml, diagram(pulled.text), diagram(pulled.base));
  expect([...pulled.conflicts, ...made.warnings]).toEqual([]);
  return { text: pulled.text, xml: made.xml };
};
const cell = (xml: string, id: string) => {
  const found = DrawioFile.parse(xml).cells.get(id);
  if (!found) throw new Error(id);
  return found;
};
const styleOf = (xml: string, id: string) =>
  new Map(
    cell(xml, id)
      .style.split(';')
      .filter(Boolean)
      .map((s) => s.split('=') as [string, string]),
  );
const onPage = (xml: string, id: string) => {
  const file = DrawioFile.parse(xml);
  return file.absolute(file.cells.get(id) as never);
};
/** 中の図形が、タブより下で、枠の中にある。 */
const expectInside = (xml: string, box: string, ids: string[]) => {
  const frame = cell(xml, box);
  for (const id of ids) {
    const { rect } = cell(xml, id);
    expect(cell(xml, id).ref('parent'), id).toBe(box);
    expect(rect.y).toBeGreaterThanOrEqual(Number(styleOf(xml, box).get('tabHeight')));
    expect(rect.x + rect.width).toBeLessThanOrEqual(frame.rect.width);
    expect(rect.y + rect.height).toBeLessThanOrEqual(frame.rect.height);
  }
};

describe('中に図形を入れたパッケージ', () => {
  // @verifies SPEC-DSL-019
  it('UT-PKG-01 @package の付いたグループを読み書きし、ほかの形は書き間違いとする', () => {
    const d = diagram(TEXT);
    expect(d.nodes[0]).toEqual({
      id: 'sales',
      label: '販売',
      parent: null,
      group: true,
      shape: 'package',
    });
    expect(format(d)).toBe(TEXT);
    expect(diagram('group a@package{\n}').nodes[0]).toMatchObject({ label: 'a', shape: 'package' });
    expect(diagram('group a [@package] {\n}').nodes[0]).toMatchObject({ label: '@package' });
    expect(diagram('group a [@package] {\n}').nodes[0]?.shape).toBeUndefined();
    for (const wrong of ['@cylinder', '@class', '@zzzzzz']) {
      const { errors } = parse(`a [A]\n  group g [G] ${wrong} {\n  b [B]\n}\n`);
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({ line: 2, start: 14, end: 14 + wrong.length });
      expect(errors[0]?.fix).toBeUndefined();
    }
  });

  // @verifies SPEC-EXT-019
  it.each([PALETTE, OLD])(
    'UT-PKG-02 図のパッケージを中身ごと取り出し、そのまま保存しても図は変わらない',
    (style) => {
      const xml = drawn(style);
      const found = extract(xml);
      expect(found.text).toBe(TEXT);
      expect(found.xml).toBe(xml);
      expect(save(xml, TEXT, TEXT)).toEqual({ text: TEXT, xml });
      expect(save(xml, TEXT)).toEqual({ text: TEXT, xml });
    },
  );

  // @verifies SPEC-PAT-043
  it('UT-PKG-03 新しいパッケージはパレットと同じ形で、中の図形がタブの下に収まる', () => {
    const text = `group a [外] @package {\n  ${TEXT.split('\n\n')[0]?.replaceAll('\n', '\n  ')}\n}\ngroup e [空] @package {\n}\n`;
    const { xml } = patch('', diagram(text));
    expect(Object.fromEntries(styleOf(xml, 'sales'))).toEqual(
      Object.fromEntries(
        PALETTE.split(';')
          .filter(Boolean)
          .map((s) => s.split('=')),
      ),
    );
    expectInside(xml, 'sales', ['Order', 'Item']);
    expectInside(xml, 'a', ['sales']);
    expect(diagram(extract(xml).text)).toEqual(diagram(text));
    const made = patch('', diagram(TEXT)).xml;
    expect(extract(made).text).toBe(TEXT);
    expectInside(made, 'sales', ['Order', 'Item']);
  });

  // @verifies SPEC-PAT-043
  it.each([PALETTE, OLD])(
    'UT-PKG-04 中の図形のラベルだけを変えると、ほかは 1 文字も変わらない',
    (style) => {
      const xml = drawn(style).replace(
        /(<mxCell id="e"[\s\S]*?as="geometry")\s*\/>/,
        '$1><Array as="points"><mxPoint x="310" y="140" /></Array></mxGeometry>',
      );
      expect(xml).toContain('mxPoint');
      expect(save(xml, TEXT.replace('[注文]', '[受注]'), TEXT).xml).toBe(
        xml.replace('"注文"', '"受注"'),
      );
    },
  );

  // @verifies SPEC-PUL-017 SPEC-PAT-043
  it('UT-PKG-05 前からのグループの行には @package を足し、図は変えない', () => {
    const old = TEXT.replace(' @package', '');
    for (const style of [PALETTE, OLD]) {
      const xml = drawn(style);
      expect(save(xml, old, old)).toEqual({ text: TEXT, xml });
      expect(save(xml, old).xml).toBe(xml);
      // 足した後に消しても、枠は変えない
      expect(save(xml, old, TEXT)).toEqual({ text: old, xml });
    }
  });

  // @verifies SPEC-PAT-043
  it('UT-PKG-06 長い名前に合わせてタブを広げ、中の図形はページの上で動かさない', () => {
    const { xml } = patch('', diagram(TEXT));
    const width = (x: string) => Number(styleOf(x, 'sales').get('tabWidth'));
    const wide = save(xml, TEXT.replace('[販売]', '[とても長い名前の販売管理]'), TEXT).xml;
    expect(width(wide)).toBeGreaterThan(width(xml));
    expect(cell(wide, 'sales').rect).toEqual(cell(xml, 'sales').rect);
    const tall = save(xml, TEXT.replace('[販売]', '[1\\n2\\n3\\n4]'), TEXT).xml;
    expect(Number(styleOf(tall, 'sales').get('tabHeight'))).toBeGreaterThan(64);
    expectInside(tall, 'sales', ['Order', 'Item']);
    for (const id of ['Order', 'Item']) expect(onPage(tall, id)).toEqual(onPage(xml, id));
    // 新しく作るときも、枠はタブより広い
    const made = patch(
      '',
      diagram('group p [とても長い名前の販売管理] @package {\n  a [A]\n}\n'),
    ).xml;
    expect(cell(made, 'p').rect.width).toBeGreaterThan(Number(styleOf(made, 'p').get('tabWidth')));
    // 名前を真ん中に出しているパッケージのタブには触らない
    const plain = drawn(OLD);
    expect(save(plain, TEXT.replace('[販売]', '[販売管理]'), TEXT).xml).toBe(
      plain.replace('"販売"', '"販売管理"'),
    );
  });

  // @verifies SPEC-PAT-043
  it('UT-PKG-07 ふつうのグループや単体のパッケージから変えられ、色を残す', () => {
    const plain = TEXT.replace(' @package', '');
    const swimlane = drawn('swimlane;startSize=23;html=1;fillColor=lightblue;').replace(
      /y="60"/g,
      'y="25"',
    );
    const changed = save(swimlane, TEXT, plain).xml;
    expect(cell(changed, 'sales').style).not.toMatch(/swimlane|startSize/);
    expect(styleOf(changed, 'sales').get('fillColor')).toBe('lightblue');
    expectInside(changed, 'sales', ['Order', 'Item']);
    for (const id of ['Order', 'Item']) expect(onPage(changed, id)).toEqual(onPage(swimlane, id));

    for (const [style, shape] of [
      [OLD, ' @package'],
      ['rounded=0;html=1;fillColor=lightblue;', ''],
    ] as const) {
      const one = wrap(box('sales', '販売', [100, 100, 70, 50], style));
      const made = save(one, TEXT, `sales [販売]${shape}\n`).xml;
      expect(extract(made).text).toBe(TEXT);
      expect(styleOf(made, 'sales').get('labelInHeader')).toBe('1');
      expect(styleOf(made, 'sales').get('fillColor')).toBe('lightblue');
      expectInside(made, 'sales', ['Order', 'Item']);
      expect(cell(made, 'sales').rect).toMatchObject({ x: 100, y: 100 });
    }
  });

  // @verifies SPEC-PUL-017
  it('UT-PKG-08 図でパッケージに図形を入れると、行が @package の付いたグループに変わる', () => {
    const xml = wrap(
      [
        box('sales', '販売', [100, 100, 400, 200], OLD),
        box('Order', '注文', [30, 60], '', 'sales'),
      ].join(''),
    );
    const base = 'sales [販売]  @package\nOrder [注文]\n';
    expect(save(xml, `# メモ\n${base}`, base)).toEqual({
      text: '# メモ\ngroup sales [販売] @package {\n  Order [注文]\n}\n',
      xml,
    });
    // 図で足したパッケージ
    expect(save(xml, 'a [A]\n', 'a [A]\n').text).toContain('group sales [販売] @package {\n');
  });

  // @verifies SPEC-PUL-017
  it('UT-PKG-09 図で枠の種類を変えると、@package だけを足すか消す', () => {
    const lane = drawn('swimlane;startSize=23;html=1;');
    const plain = TEXT.replace(' @package', '');
    for (const head of ['group sales [販売] @package {', 'group sales [販売]   @package{']) {
      const written = TEXT.replace('group sales [販売] @package {', head);
      expect(save(lane, written, TEXT)).toEqual({ text: plain, xml: lane });
    }
    expect(
      save(drawn(PALETTE), plain.replace('group sales [販売]', 'group sales  [販売]'), plain).text,
    ).toBe(TEXT.replace('group sales [販売]', 'group sales  [販売]'));
  });

  // @verifies SPEC-PAT-043
  it('UT-PKG-10 中身をすべて出すと、単体のパッケージに戻る', () => {
    const { xml } = patch('', diagram(TEXT));
    const text = 'sales [販売] @package\nOrder [注文]\nItem [明細]\n\nOrder -> Item\n';
    const out = save(xml, text, TEXT);
    expect(out.text).toBe(text);
    expect(diagram(extract(out.xml).text)).toEqual(diagram(text));
    expect(save(out.xml, text, text)).toEqual({ text, xml: out.xml });
    for (const id of ['Order', 'Item']) expect(cell(out.xml, id).ref('parent')).toBe('1');
  });
});
