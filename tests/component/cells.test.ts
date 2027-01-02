import { describe, expect, it } from 'vitest';
import { alignText } from '../../src/core/align';
import { compareBook } from '../../src/core/compare';
import { DrawioFile } from '../../src/core/drawio';
import { extract } from '../../src/core/extract';
import { parse } from '../../src/core/parser';
import { patch } from '../../src/core/patch';
import { pull } from '../../src/core/pull';
import { mentionsAt, renameColumn } from '../../src/core/rename';
import { box, compress, line, wrap } from '../fixtures';

const FRAME =
  'shape=table;startSize=30;container=1;collapsible=1;childLayout=tableLayout;fixedRows=1;rowLines=0;fontStyle=1;align=center;resizeLast=1;html=1;';
const ROW =
  'shape=tableRow;horizontal=0;startSize=0;swimlaneHead=0;swimlaneBody=0;fillColor=none;collapsible=0;dropTarget=0;top=0;left=0;right=0;bottom=0;';
const CELL =
  'shape=partialRectangle;connectable=0;fillColor=none;top=0;left=0;bottom=0;right=0;overflow=hidden;whiteSpace=wrap;html=1;';
const WIDTHS = [40, 110, 70, 130];
/** 欄の文字を並べて、Draw.io の表を作る。新規作成の実装は使わない。 */
const tableOf = (table: string[][], widths = WIDTHS, id = 't', style = '') => {
  const total = widths.reduce((a, b) => a + b, 0);
  const rows = table.flatMap((cells, i) => {
    let x = 0;
    return [
      box(`${id}r${i}`, '', [0, 30 + i * 30, total, 30], ROW, id),
      ...cells.map((text, k) => {
        const width = widths[k] ?? 50;
        x += width;
        const look = `${CELL}fontColor=#00000${k};${style}`;
        return box(`${id}r${i}c${k}`, text, [x - width, 0, width, 30], look, `${id}r${i}`);
      }),
    ];
  });
  return [box(id, '注文', [40, 60, total, 30 + table.length * 30], FRAME), ...rows].join('\n');
};
const figure = (...args: Parameters<typeof tableOf>) => wrap(tableOf(...args));
const ORDERS = [
  ['PK', 'id', 'int', '注文番号'],
  ['FK1', 'user_id', 'int', '注文した人'],
  ['', 'memo', '', ''],
];
const TEXT = `t [注文]  @table {
  PK id       | int | 注文番号
  FK1 user_id | int | 注文した人
  memo
}
`;
const members = (text: string) => {
  const { errors, diagram } = parse(text);
  expect(errors, text).toEqual([]);
  return diagram.nodes[0]?.members;
};
const save = (xml: string, text: string, base?: string) => {
  const pulled = base === undefined ? { xml, text, base: '' } : pull(xml, text, base);
  const before = base === undefined ? undefined : parse(pulled.base).diagram;
  return { ...patch(pulled.xml, parse(pulled.text).diagram, before), text: pulled.text };
};
/** 行がすき間なく積まれ、どの行も欄の数と幅が同じことを確かめて、欄の文字を返す。 */
const grid = (xml: string, id = 't') => {
  const file = DrawioFile.parse(xml);
  const frame = file.cells.get(id);
  let y = 30;
  let widths: number[] | undefined;
  const found = file.children(id).filter((c) => c.isVertex);
  const texts = found.map((row) => {
    expect(row.rect).toMatchObject({ x: 0, y, width: frame?.rect.width });
    y += row.rect.height;
    let x = 0;
    const cells = file.children(row.id);
    for (const { rect } of cells) {
      expect(rect).toMatchObject({ x, y: 0, height: row.rect.height });
      x += rect.width;
    }
    expect(x).toBe(row.rect.width);
    const here = cells.map((c) => c.rect.width);
    expect(here).toEqual(widths ?? here);
    widths = here;
    return cells.map((c) => c.label);
  });
  expect(frame?.rect.height).toBe(y);
  return { texts, widths };
};

describe('欄が 3 つ以上ある表', () => {
  // @verifies SPEC-DSL-027
  it('UT-CEL-01 前後に空白のある | で欄を分け、欄の中の | と空の欄を書ける', () => {
    expect(members(TEXT)).toEqual([
      'PK id | int | 注文番号',
      'FK1 user_id | int | 注文した人',
      'memo',
    ]);
    const rows = 'a|b\nPK  x   |   int\nx | | y\n| z\nx | _ |\nx | a \\| b | 1\\n2\nx | a||b\n|';
    expect(members(`t [T] @table {\n${rows}\n}`)).toEqual([
      'a|b',
      'PK x | int',
      'x | _ | y',
      '_ | z',
      'x',
      'x | a \\| b | 1\n2',
      'x | a||b',
      '_',
    ]);
    // クラスの行では、ただの文字
    expect(members('c [C] @class {\n  a | b |\n}')).toEqual(['a | b |']);
  });

  // @verifies SPEC-EXT-026 SPEC-PAT-001
  it('UT-CEL-02 欄をそろえて取り出し、変えなければ全ての文字を保つ', () => {
    for (const xml of [figure(ORDERS), compress(figure(ORDERS))]) {
      const out = extract(xml);
      expect(out).toMatchObject({ text: TEXT, xml, hidden: 0 });
      expect(save(xml, out.text)).toMatchObject({ changed: false, xml });
      expect(save(xml, out.text, out.text)).toMatchObject({ changed: false, xml });
      expect(compareBook(xml, out.text)).toEqual([]);
      expect(alignText(out.text)).toBe(out.text);
    }
    // 欄の中のいろいろ
    const odd = figure([
      ['PK', 'a | b', '|', 'c |'],
      ['', '', 'string | null', '1&#10;2'],
      ['', 'a|b', 'x || y', '\\n'],
      ['', '| x', '', '|a'],
    ]);
    const out = extract(odd);
    expect(out.text).toContain('@table {\n  PK a \\| b');
    expect(out.text).toContain('_         | string \\| null | 1\\n2\n');
    expect(save(odd, out.text, out.text)).toMatchObject({ changed: false, xml: odd });
    expect(extract(patch('', parse(out.text).diagram).xml).text).toBe(out.text);
  });

  // @verifies SPEC-EXT-026
  it('UT-CEL-03 印の欄がない表も読み、欄の数が違う表と結合した表はグループのままにする', () => {
    const named = [
      ['名前', '型', '説明'],
      ['PK id', 'int', ''],
      ['', '', 'x'],
    ];
    const xml = figure(named, [100, 60, 90]);
    const text = 't [注文]  @table {\n  名前  | 型 | 説明\n  PK id | int\n  _     | _  | x\n}\n';
    expect(extract(xml).text).toBe(text);
    expect(save(xml, text, text).xml).toBe(xml);
    const next = save(
      xml,
      text.replace('int', 'int | 番号').replace('  _ ', '  FK a | b\n  _ '),
      text,
    );
    expect(grid(next.xml)).toEqual({
      texts: [
        ['名前', '型', '説明'],
        ['PK id', 'int', '番号'],
        ['FK a', 'b', ''],
        ['', '', 'x'],
      ],
      widths: [100, 60, 90],
    });
    const ragged = [ORDERS[0] as string[], ['', 'a', 'b'], ORDERS[1] as string[]];
    const cases = {
      欄の数が違う: figure(ragged),
      横に結合: figure(ORDERS, WIDTHS, 't', 'colspan=2;'),
      縦に結合: figure(ORDERS, WIDTHS, 't', 'rowspan=2;'),
      欄が1つ: figure([['a'], ['b']], [100]),
      印でない2つの欄: figure([['メモ', 'b']], [100, 60]),
      下線だけの名前: figure([['', '_', 'b']]),
    };
    for (const [name, source] of Object.entries(cases)) {
      const out = extract(source);
      expect(out.text, name).toContain('group t');
      expect(save(source, out.text, out.text), name).toMatchObject({ changed: false });
    }
  });

  // @verifies SPEC-PAT-053
  it('UT-CEL-04 1 つの欄だけを書き換えると、その欄だけが変わる', () => {
    const xml = figure(ORDERS);
    const edit = (from: string, to: string) => save(xml, TEXT.replace(from, to), TEXT).xml;
    expect(edit('注文した人', '買った人')).toBe(xml.replace('注文した人', '買った人'));
    expect(edit('user_id | int', 'user_id | bigint')).toBe(
      xml.replace(/(id="tr1c2" value=")int/, '$1bigint'),
    );
    expect(edit('FK1 ', 'FK2 ')).toBe(xml.replace('FK1', 'FK2'));
    expect(edit('memo', 'memo | _ | 覚え書き')).toBe(
      xml.replace(/(id="tr2c3" value=")/, '$1覚え書き'),
    );
    expect(edit(' | 注文した人', '')).toBe(xml.replace('注文した人', ''));
    // 欄に入りきらない説明なら、行を高くする
    const long = grid(edit('注文した人', '長い説明'.repeat(12)));
    expect(long.widths).toEqual(WIDTHS);
  });

  // @verifies SPEC-PAT-053
  it('UT-CEL-05 行を足すと今ある行と同じ欄ができ、多く書くと表に欄が増える', () => {
    const xml = figure(ORDERS);
    const added = save(
      xml,
      TEXT.replace('  memo\n', '  memo\n  FK2 shop_id | int\n  total\n'),
      TEXT,
    );
    expect(grid(added.xml)).toEqual({
      texts: [...ORDERS, ['FK2', 'shop_id', 'int', ''], ['', 'total', '', '']],
      widths: WIDTHS,
    });
    const file = DrawioFile.parse(added.xml);
    const last = file.children(file.children('t').at(-1)?.id ?? '');
    // 欄ごとの見た目も、今ある行と同じ
    expect(last.map((c) => /fontColor=#\d+/.exec(c.style)?.[0])).toEqual(
      [0, 1, 2, 3].map((k) => `fontColor=#00000${k}`),
    );
    expect(save(added.xml, added.text, added.text).changed).toBe(false);

    const wider = save(xml, TEXT.replace('注文番号', '注文番号 | not null'), TEXT);
    const grown = grid(wider.xml);
    expect(grown.texts.map((r) => r[4])).toEqual(['not null', '', '']);
    expect(grown.widths?.slice(0, 4)).toEqual(WIDTHS);
    expect(extract(wider.xml).text).toContain('| not null\n');
    // 欄が 2 つの表にも足せる。元に戻しても、空の欄は残る
    const two = figure(
      [
        ['PK', 'id'],
        ['', 'a'],
      ],
      [30, 150],
    );
    const base = 't [注文]  @table {\n  PK id\n  a\n}\n';
    const three = save(two, base.replace('id', 'id | int'), base);
    expect(grid(three.xml).texts).toEqual([
      ['PK', 'id', 'int'],
      ['', 'a', ''],
    ]);
    const back = save(three.xml, base, three.text);
    expect(grid(back.xml).texts).toEqual([
      ['PK', 'id', ''],
      ['', 'a', ''],
    ]);
    expect(extract(back.xml).text).toBe(base);
    // 並べ替えと削除
    const sorted = 't [注文]  @table {\n  memo\n  PK id | int | 注文番号\n}\n';
    expect(grid(save(xml, sorted, TEXT).xml).texts).toEqual([ORDERS[2], ORDERS[0]]);
    // 主キーにすると、印と名前だけの見た目が変わる
    const keyed = DrawioFile.parse(save(xml, TEXT.replace('  memo', '  PK memo'), TEXT).xml);
    expect(keyed.children('tr2').map((c) => /fontStyle=(\d)/.exec(c.style)?.[1])).toEqual([
      '1',
      '5',
      undefined,
      undefined,
    ]);
  });

  // @verifies SPEC-PAT-053
  it('UT-CEL-06 新しい表を欄の数だけ作り、表の名前と文字が入る幅にする', () => {
    for (const text of [
      TEXT,
      't [とても長い名前の、注文の明細を入れておく表]  @table {\n  a | b\n}\n',
      't [T]  @table {\n  a\n  b | int\n  c | _ | 説明\n}\n',
    ]) {
      const { xml, warnings } = patch('', parse(text).diagram);
      expect(warnings).toEqual([]);
      const made = extract(xml).text;
      expect(parse(made).diagram).toEqual(parse(text).diagram);
      grid(xml);
      expect(save(xml, made, made).changed).toBe(false);
    }
  });

  // @verifies SPEC-PAT-053 SPEC-PUL-015
  it('UT-CEL-07 前の版が書いた空白つきの | は、欄を分けずに \\| に直す', () => {
    const two = figure(
      [
        ['PK', 'id'],
        ['', 'type: string | null'],
      ],
      [30, 150],
    );
    const old = 't [注文]  @table {\n  PK id\n  type: string | null\n}\n';
    const now = old.replace('string |', 'string \\|');
    expect(extract(two).text).toBe(now);
    expect(save(two, old, old)).toMatchObject({ text: now, xml: two, changed: false });
    // 前回のテキストが分からなくても、図は変えない
    expect(save(two, old)).toMatchObject({ xml: two, changed: false });
    expect(grid(save(two, old.replace('PK id', 'PK key')).xml).texts).toEqual([
      ['PK', 'key'],
      ['', 'type: string | null'],
    ]);
    // 空白のない | は、前の版と同じ
    const tight = figure(
      [
        ['PK', 'id'],
        ['', 'type: string|null'],
      ],
      [30, 150],
    );
    expect(extract(tight).text).toBe(old.replace('string | null', 'string|null'));
  });

  // @verifies SPEC-DSL-024 SPEC-EXT-022 SPEC-VSC-030
  it('UT-CEL-08 列につながる矢印と、列の名前の変更が働く', () => {
    const users = tableOf([['PK', 'id', 'int', '']], WIDTHS, 'u');
    const xml = wrap([tableOf(ORDERS), users, line('e', 'tr1', 'ur0', '')].join('\n'));
    const { text } = extract(xml);
    expect(text).toContain('t.user_id -> u.id\n');
    expect(save(xml, text, text)).toMatchObject({ changed: false, xml });
    const moved = save(xml, text.replace('t.user_id ->', 't.memo ->'), text);
    expect(DrawioFile.parse(moved.xml).cells.get('e')?.ref('source')).toBe('tr2');
    // 名前のところだけを指す
    const lines = text.split('\n');
    const at = lines.findIndex((l) => l.includes('FK1'));
    const start = lines[at]?.indexOf('user_id') ?? 0;
    expect(mentionsAt(text, at, start)).toMatchObject([{ start }, { line: lines.length - 2 }]);
    expect(renameColumn(text, at, start, 'buyer')).toMatchObject([
      { line: at, start, end: start + 7, text: 'buyer' },
      { text: 'buyer' },
    ]);
    expect(renameColumn(text, at, start, 'a | b')).toEqual([]);
    expect(mentionsAt(text, at, lines[at]?.indexOf('int') ?? 0)).toEqual([]);
  });

  // @verifies SPEC-PUL-015
  it('UT-CEL-09 図で変えた欄を取り込み、グループで書いた前からのテキストでは図を変えない', () => {
    const xml = figure(ORDERS);
    const text = TEXT.replace('  memo', '  # 自由に\n  memo');
    const pulled = pull(xml.replace('注文した人', '買った人'), text, text);
    expect(pulled).toMatchObject({ text: text.replace('注文した人', '買った人'), conflicts: [] });
    // 前の版の取り出し方
    const part = (cells: string[], i: number) =>
      `  group tr${i} [] {\n${cells.flatMap((c, k) => (c ? [`    tr${i}c${k} [${c}]\n`] : [])).join('')}  }\n`;
    const old = `group t [注文] {\n${ORDERS.map(part).join('')}}\n`;
    expect(save(xml, old, old)).toMatchObject({ text: old, xml, changed: false });
    expect(save(xml, old)).toMatchObject({ xml, changed: false });
    expect(save(xml, TEXT, old)).toMatchObject({ text: TEXT, xml, changed: false });
  });
});
