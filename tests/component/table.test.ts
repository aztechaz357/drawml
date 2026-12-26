import { describe, expect, it } from 'vitest';
import { completeId } from '../../src/core/complete';
import { DrawioFile } from '../../src/core/drawio';
import { extract } from '../../src/core/extract';
import { format } from '../../src/core/formatter';
import { cellsAt, findLinks, linesOf } from '../../src/core/links';
import { t } from '../../src/core/messages';
import { parse } from '../../src/core/parser';
import { patch } from '../../src/core/patch';
import { pull } from '../../src/core/pull';
import { symbols } from '../../src/core/symbols';
import { box, compress, line, wrap } from '../fixtures';

const TEXT = `Order [Order]  @table {
  PK id
  FK1 customer_id
  total: int
}
`;
const diagram = (text: string) => {
  const result = parse(text);
  expect(result.errors, text).toEqual([]);
  return result.diagram;
};
const members = (text: string) => diagram(text).nodes[0]?.members;

// パレットの Table 1。新規作成の実装を使わずに組み立てる。
const FRAME =
  'shape=table;startSize=30;container=1;collapsible=1;childLayout=tableLayout;fixedRows=1;rowLines=0;fontStyle=1;align=center;resizeLast=1;html=1;fillColor=lightblue;';
const ROW =
  'shape=tableRow;horizontal=0;startSize=0;swimlaneHead=0;swimlaneBody=0;fillColor=none;collapsible=0;dropTarget=0;points=[[0,0.5],[1,0.5]];portConstraint=eastwest;top=0;left=0;right=0;bottom=0;';
const CELL =
  'shape=partialRectangle;connectable=0;fillColor=none;top=0;left=0;bottom=0;right=0;overflow=hidden;whiteSpace=wrap;html=1;';
const NAME = `${CELL}align=left;spacingLeft=6;`;
const frame = (style = FRAME) => box('Order', 'Order', [40, 60, 180, 120], style);
const row = (id: string, mark: string, name: string, at: number, isKey = false) =>
  [
    box(id, '', [0, at, 180, 30], isKey ? ROW.replace('bottom=0', 'bottom=1') : ROW, 'Order'),
    box(`${id}m`, mark, [0, 0, 30, 30], isKey ? `${CELL}fontStyle=1;` : CELL, id),
    box(`${id}n`, name, [30, 0, 150, 30], isKey ? `${NAME}fontStyle=5;` : NAME, id),
  ].join('\n');
const rows = [
  row('r1', 'PK', 'id', 30, true),
  row('r2', 'FK1', 'customer_id', 60),
  row('r3', '', 'total: int', 90),
];
const source = wrap([frame(), ...rows].join('\n'));
const save = (next: string, xml = source, base = TEXT) => {
  const pulled = pull(xml, next, base);
  const patched = patch(pulled.xml, diagram(pulled.text), diagram(pulled.base));
  return {
    text: pulled.text,
    xml: patched.xml,
    warnings: [...pulled.conflicts, ...patched.warnings],
  };
};
/** 行がすき間なく積み重なり、欄の幅がそろっていることを確かめて、行ごとの文字を返す。 */
const grid = (xml: string, id = 'Order') => {
  const file = DrawioFile.parse(xml);
  const table = file.cells.get(id);
  let y = Number(/startSize=(\d+)/.exec(table?.style ?? '')?.[1]);
  const list = file.inOrder().filter((c) => c.ref('parent') === id && c.isVertex);
  const found = list.map((r) => {
    expect(r.rect).toMatchObject({ x: 0, y, width: table?.rect.width });
    y += r.rect.height;
    const [mark, name] = file.children(r.id);
    if (!mark || !name) throw new Error(r.id);
    expect(name.rect.x).toBe(mark.rect.width);
    expect(mark.rect.width + name.rect.width).toBe(r.rect.width);
    expect([mark.rect.height, name.rect.height]).toEqual([r.rect.height, r.rect.height]);
    return { id: r.id, text: `${mark.label}|${name.label}`, row: r, mark, name };
  });
  if (list.length > 0) expect(table?.rect.height).toBe(y);
  return found;
};
const texts = (xml: string) => grid(xml).map((r) => r.text);

describe('ER 図の表', () => {
  // @verifies SPEC-DSL-017
  it('UT-TBL-01 1 行に 1 列を書き、先頭の PK・FK1 などを印として読む', () => {
    expect(members(TEXT)).toEqual(['PK id', 'FK1 customer_id', 'total: int']);
    expect(format(diagram(TEXT))).toBe(TEXT);
    const noted = 'A [A] @table {\n  # メモ\n  PK   id\n\n  PK,FK1 a\\nb\n  _\n}\nB [B] @table\n';
    expect(members(noted)).toEqual(['PK id', 'PK,FK1 a\nb', '_']);
    expect(diagram(noted).nodes[1]?.members).toEqual([]);
    expect(parse('A [A] @table {\n  a\n  --\n}\n').errors).toMatchObject([{ line: 3, start: 2 }]);
    expect(parse('A [A] @table {\n  a\n').errors).toMatchObject([{ line: 1 }]);
    // 列は id や矢印と取り違えない
    const text = 'id [N]\nA [A] @table {\n  id\n  name [x]\n  a -> b\n}\nid -> A\n';
    expect(diagram(text).edges).toHaveLength(1);
    expect(completeId(text, 2, 4)).toBeUndefined();
    expect(symbols(text).map((s) => [s.id, s.lastLine])).toEqual([
      ['id', 0],
      ['A', 5],
    ]);
  });

  // @verifies SPEC-EXT-016 SPEC-PAT-001
  it('UT-TBL-02 パレットの表をまとめて取り出し、変えなければ全ての文字を保つ', () => {
    for (const xml of [source, compress(source)]) {
      const out = extract(xml);
      expect(out).toMatchObject({ text: TEXT, xml, hidden: 0 });
      expect(patch(xml, diagram(out.text))).toMatchObject({ changed: false, xml });
    }
    // 印のいろいろと、Draw.io で足したばかりの空の行
    const marks = wrap(
      [
        frame(),
        row('a', 'PK,FK1', 'a', 30),
        row('b', 'PK FK', 'b', 60),
        row('c', '', '', 90),
        row('d', 'PK', '', 120),
      ].join('\n'),
    );
    const text = 'Order [Order]  @table {\n  PK,FK1 a\n  PK FK b\n  _\n  PK _\n}\n';
    expect(extract(marks).text).toBe(text);
    expect(save(text, marks, text)).toMatchObject({ text, xml: marks, warnings: [] });
    // 折りたたんでも、印のほかは変わらない
    const folded = source.replace('parent="1" vertex="1"', 'parent="1" collapsed="1" vertex="1"');
    expect(extract(folded).text).toBe(TEXT.replace('@table', '@table @collapsed'));
  });

  // @verifies SPEC-EXT-016
  it('UT-TBL-03 1 行 1 列で書けない表は、部品を並べたグループのままにする', () => {
    const all = [frame(), ...rows];
    const cases = {
      箱が混ざる: [...all, box('x', 'Box', [0, 120], 'html=1;', 'Order')],
      欄が3つ: [...all, box('x', 'int', [150, 0, 30, 30], CELL, 'r3')],
      印でない文字: [...all, row('x', 'メモ', 'a', 120)],
      印と紛れる名前: [...all, row('x', '', 'PK a', 120)],
      コメントと紛れる: [...all, row('x', '', '# a', 120)],
      閉じかっこ: [...all, row('x', '', '}', 120)],
      欄をまとめた: [frame(), rows[0]?.replaceAll('html=1;', 'html=1;colspan=2;')],
      見出しがない: [frame(FRAME.replace('startSize=30', 'startSize=0')), ...rows],
    };
    for (const [name, cells] of Object.entries(cases)) {
      expect(extract(wrap(cells.join('\n'))).text, name).toContain('group Order');
    }
  });

  // @verifies SPEC-EXT-016
  it('UT-TBL-04 列につながる線を列の名前付きで読み、図のつなぎ先は変えない', () => {
    const other = box('User', 'User', [400, 60]);
    const self = line('s', 'r3n', 'r1', 'parent').replace('parent="1"', 'parent="Order"');
    const xml = wrap(
      [frame(), ...rows, other, line('e', 'r2', 'User', 'belongs'), self].join('\n'),
    );
    const out = extract(xml);
    expect(out).toMatchObject({ xml, hidden: 0 });
    expect(out.text).toContain('Order.customer_id -> User : belongs\n');
    expect(out.text).toContain('Order.total -> Order.id : parent\n');
    expect(patch(xml, diagram(out.text))).toMatchObject({ changed: false });

    const edit = (from: string, to: string) => save(out.text.replace(from, to), xml, out.text);
    // ラベルだけを変える
    expect(edit('belongs', 'has').xml).toBe(xml.replace('belongs', 'has'));
    const ends = (text: string, id = 'e') => {
      const edge = DrawioFile.parse(text).cells.get(id);
      return edge && [edge.ref('source'), edge.ref('target')];
    };
    // ほかの列を変えても、つながったまま。消した列の線は、表に残る
    expect(ends(edit('  total: int\n', '  total: int\n  memo\n').xml)).toEqual(['r2', 'User']);
    const cut = save(
      out.text.replace('  FK1 customer_id\n', '').replace('Order.customer_id', 'Order'),
      xml,
      out.text,
    );
    expect(ends(cut.xml)).toEqual(['Order', 'User']);
    expect(ends(cut.xml, 's')).toEqual(['r3n', 'r1']);
    expect(cut.warnings).toEqual([]);
    expect(extract(cut.xml).text).toBe(cut.text);
    // 矢印を消す、表ごと消す
    expect(ends(edit('Order.customer_id -> User : belongs\n', '').xml)).toBeUndefined();
    const gone = save('User [User]\n', xml, out.text);
    expect([...DrawioFile.parse(gone.xml).cells.keys()]).toEqual(['0', '1', 'User']);
    // 別の形にしても、線は外れない
    const plain = save(
      out.text.replace(/@table \{[^}]*\}/, '@rounded').replace(/Order\.\w+/g, 'Order'),
      xml,
      out.text,
    );
    expect(ends(plain.xml)).toEqual(['Order', 'User']);
    expect(ends(plain.xml, 's')).toEqual(['Order', 'Order']);
    // 選択の連動
    const links = findLinks(xml, out.text);
    expect(linesOf(links, 0, ['r2n'])).toEqual([{ line: 0, lastLine: 4 }]);
    expect(cellsAt(links, [{ start: 2, end: 2 }])).toEqual([{ page: 0, ids: ['Order'] }]);
  });

  // @verifies SPEC-PAT-035
  it('UT-TBL-05 新しく書くと、パレットと同じ部品で表を作る', () => {
    for (const text of [
      TEXT,
      'Order [Order]  @table\n',
      'Order [注文\\n(orders)]  @table {\n  PK,FK1 a\n  PK,FK2 b\n  _\n}\n',
      `Order [O]  @table {\n  ${'長い名前'.repeat(20)}\n}\n`,
      `${TEXT}User  [User]\n\nOrder 0..*--1 User\n`,
    ]) {
      const { xml, warnings } = patch('', diagram(text));
      expect(warnings).toEqual([]);
      expect(diagram(extract(xml).text)).toEqual(diagram(text));
      grid(xml);
    }
    const [id, customer, total] = grid(patch('', diagram(TEXT)).xml);
    expect([id?.text, customer?.text, total?.text]).toEqual([
      'PK|id',
      'FK1|customer_id',
      '|total: int',
    ]);
    expect([id, customer, total].map((r) => /bottom=\d/.exec(r?.row.style ?? '')?.[0])).toEqual([
      'bottom=1',
      'bottom=0',
      'bottom=0',
    ]);
    expect(id?.name.style).toContain('fontStyle=5');
    expect(customer?.name.style).not.toContain('fontStyle');
  });

  // @verifies SPEC-PAT-035
  it('UT-TBL-06 変えた列だけが変わり、足す・消す・並べ替えると、見た目を残して積み直す', () => {
    expect(save(TEXT.replace('total: int', 'total: money')).xml).toBe(
      source.replace('total: int', 'total: money'),
    );
    expect(save(TEXT.replace('FK1 ', 'FK2 ')).xml).toBe(source.replace('FK1', 'FK2'));
    expect(save(TEXT.replace('[Order]', '[注文]')).xml).toBe(
      source.replace('value="Order"', 'value="注文"'),
    );

    const added = save(TEXT.replace('  total', '  FK2 shop_id\n  total'));
    expect(texts(added.xml)).toEqual(['PK|id', 'FK1|customer_id', 'FK2|shop_id', '|total: int']);
    expect(DrawioFile.parse(added.xml).cells.get('Order')?.rect).toEqual({
      x: 40,
      y: 60,
      width: 180,
      height: 150,
    });
    const removed = save(TEXT.replace('  FK1 customer_id\n', ''));
    expect(texts(removed.xml)).toEqual(['PK|id', '|total: int']);
    expect(removed.xml).not.toContain('"r2');
    const sorted = `Order [Order]  @table {\n  PK id\n  total: int\n  FK1 customer_id\n}\n`;
    const moved = save(sorted);
    expect(grid(moved.xml).map((r) => r.id)).toEqual(['r1', 'r3', 'r2']);
    expect(extract(moved.xml).text).toBe(sorted);

    // 主キーが増えると、見た目と区切りの線もそろう
    const keyed = save(TEXT.replace('FK1 customer_id', 'PK,FK1 customer_id'));
    const lines = (xml: string) => grid(xml).map((r) => /bottom=(\d)/.exec(r.row.style)?.[1]);
    expect(lines(keyed.xml)).toEqual(['0', '1', '0']);
    expect(grid(keyed.xml)[1]?.name.style).toContain('fontStyle=5');
    // 長い印が入るだけ、欄と表を広げる
    expect(grid(keyed.xml)[1]?.mark.rect.width).toBe(50);
    const back = save(TEXT, keyed.xml, keyed.text);
    expect(lines(back.xml)).toEqual(['1', '0', '0']);
    expect(grid(back.xml)[1]?.name.style).not.toContain('fontStyle');

    const empty = save('Order [Order]  @table\n');
    expect(extract(empty.xml).text).toBe('Order [Order]  @table\n');
    expect(texts(save(TEXT, empty.xml, 'Order [Order]  @table\n').xml)).toEqual(texts(source));
    // 人が引いた線は、そのまま残す
    const custom = source.replaceAll('bottom=0;"', 'bottom=1;"');
    const own = save(TEXT.replace('  total', '  memo\n  total'), custom);
    expect(lines(own.xml)).toEqual(['1', '1', '0', '1']);
    for (const r of [added, removed, moved, keyed, back, empty, own]) {
      expect(r.warnings).toEqual([]);
    }
  });

  // @verifies SPEC-PUL-015
  it('UT-TBL-07 図での列の変更を、コメントと書いた体裁を残して取り込む', () => {
    const text = TEXT.replace('  PK id', '  # 主キー\n  PK   id')
      .replace('  total', '\n  total')
      .replaceAll('\n', '\r\n');
    const pullOf = (cells: (string | undefined)[]) =>
      pull(wrap([frame(), ...cells].join('\n')), text, TEXT).text;
    const [r1, r2, r3] = rows;
    expect(pullOf(rows)).toBe(text);
    expect(save(text, source, text)).toMatchObject({ text, xml: source, warnings: [] });
    expect(pullOf([r1, r2, r3, row('r4', '', '', 120)])).toBe(
      text.replace('int\r\n', 'int\r\n  _\r\n'),
    );
    expect(pullOf([r1, r3])).toBe(text.replace('  FK1 customer_id\r\n', ''));
    expect(pullOf([r1, r2?.replace('customer_id', 'user_id'), r3])).toBe(
      text.replace('customer_id', 'user_id'),
    );
    // 列をすべて消しても、コメントは残る
    expect(pullOf([])).toContain('# 主キー');
    expect(members(pullOf([]))).toEqual([]);
    expect(pull(source, '', '').text.trim()).toBe(TEXT.trim());
  });

  // @verifies SPEC-PUL-015
  it('UT-TBL-08 テキストと図で別の列を変えたら両方を残し、同じ列ならテキストを使って知らせる', () => {
    const figure = source.replace('total: int', 'total: money');
    const both = save(TEXT.replace('customer_id', 'user_id'), figure);
    const merged = TEXT.replace('customer_id', 'user_id').replace('int', 'money');
    expect(both).toMatchObject({ text: merged, warnings: [] });
    expect(extract(both.xml).text).toBe(merged);
    const mine = TEXT.replace('total: int', 'total: float');
    const clash = save(mine, figure);
    expect(clash.text).toBe(mine);
    expect(clash.warnings).toEqual([t().bothChanged('Order', 'columns')]);
    expect(extract(clash.xml).text).toBe(mine);
  });

  // @verifies SPEC-PUL-015 SPEC-PAT-035
  it('UT-TBL-09 グループで書いた前からのテキストは使え、@table に書き直しても図は変わらない', () => {
    const old =
      'group Order [Order] {\n  group r1 [] {\n    r1m [PK]\n    r1n [id]\n  }\n  group r2 [] {\n    r2m [FK1]\n    r2n [customer_id]\n  }\n  group r3 [] {\n    r3n [total: int]\n  }\n}\n';
    expect(save(old, source, old)).toMatchObject({ text: old, xml: source, warnings: [] });
    expect(save(TEXT, source, old)).toMatchObject({ text: TEXT, xml: source, warnings: [] });
  });

  // @verifies SPEC-PUL-015 SPEC-PAT-035
  it('UT-TBL-10 図で形が崩れたらグループに書き直し、テキストでも変えていれば消さずに知らせる', () => {
    const broken = wrap(
      [frame(), ...rows, box('x', 'Box', [0, 120], 'html=1;', 'Order')].join('\n'),
    );
    const out = save(TEXT, broken);
    expect(out).toMatchObject({ xml: broken, warnings: [] });
    expect(out.text).toContain('group Order');
    const mine = TEXT.replace('int', 'money');
    const kept = save(mine, broken);
    expect(kept).toMatchObject({ text: mine, xml: broken });
    expect(kept.warnings).toHaveLength(2);
  });

  // @verifies SPEC-PUL-015 SPEC-PAT-035
  it('UT-TBL-11 ほかの形との間で変えても、名前・色・位置が残り、部品を残さない', () => {
    const forms = [
      TEXT,
      'Order [Order]  @table\n',
      'Order [Order]  @rounded\n',
      'Order [Order]  @class {\n  PK id\n  --\n}\n',
      'Order [Order]  @requirement {\n  id: 1\n  text: T\n}\n',
    ];
    for (const from of forms) {
      const { xml } = patch('', diagram(from));
      for (const to of forms) {
        const result = patch(xml, diagram(to), diagram(from));
        expect(result.warnings).toEqual([]);
        expect(extract(result.xml).text, `${from} → ${to}`).toBe(to);
        expect(pull(result.xml, from, from)).toMatchObject({ text: to, conflicts: [] });
      }
    }
    const plain = DrawioFile.parse(
      patch(source, diagram('Order [Order] @rounded\n'), diagram(TEXT)).xml,
    );
    expect(plain.cells.size).toBe(3);
    expect(plain.cells.get('Order')?.style).toContain('fillColor=lightblue');
    expect(plain.cells.get('Order')?.rect).toMatchObject({ x: 40, y: 60 });
  });
});
