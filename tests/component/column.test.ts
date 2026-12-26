import { describe, expect, it } from 'vitest';
import { alignText } from '../../src/core/align';
import { compareBook } from '../../src/core/compare';
import { completeId } from '../../src/core/complete';
import { DrawioFile } from '../../src/core/drawio';
import { extract } from '../../src/core/extract';
import { format } from '../../src/core/formatter';
import { t } from '../../src/core/messages';
import { parse } from '../../src/core/parser';
import { patch } from '../../src/core/patch';
import { pull } from '../../src/core/pull';
import { mentionsAt, renameColumn } from '../../src/core/rename';

const TABLES = `users [Users]  @table {
  PK id
  name: text
}
orders [Orders]  @table {
  PK id
  FK1 user_id: int
  FK2 agent_id
}
`;
const TEXT = `${TABLES}
orders.user_id 0..*--1 users.id : 注文する
orders.agent_id --0..1 users.id
`;
const diagram = (text: string) => {
  const result = parse(text);
  expect(result.errors, text).toEqual([]);
  return result.diagram;
};
const draw = (text: string) => patch('', diagram(text)).xml;
const save = (text: string, xml: string, base?: string) => {
  const pulled = pull(xml, text, base);
  const patched = patch(pulled.xml, diagram(pulled.text), diagram(pulled.base));
  return {
    text: pulled.text,
    xml: patched.xml,
    warnings: [...pulled.conflicts, ...patched.warnings],
  };
};
/** 線ごとの、両端がつながっているもの。表の行なら「表/列の文字」。 */
const ends = (xml: string) => {
  const file = DrawioFile.parse(xml);
  const nameOf = (id: string | null) => {
    const cell = file.cells.get(id ?? '');
    if (!cell?.style.includes('shape=tableRow')) return cell?.id;
    return `${cell.ref('parent')}/${file.children(cell.id)[1]?.label}`;
  };
  return file
    .inOrder()
    .filter((c) => c.isEdge)
    .map((c) => `${nameOf(c.ref('source'))} > ${nameOf(c.ref('target'))}`);
};
const edgesOf = (text: string) => text.split('\n').filter((l) => /--|->/.test(l));

describe('矢印がつながる表の列', () => {
  const xml = draw(TEXT);

  // @verifies SPEC-DSL-024
  it('UT-COL-01 「表.列」と書き、空白や記号は引用符で囲み、同じ名前は #2 で見分ける', () => {
    expect(edgesOf(format(diagram(TEXT)))).toEqual(edgesOf(TEXT));
    const table = 'a [A] @table {\n  PK Row 1\n  id\n  FK1 id: int\n  _\n  "x" #2\n}\nb [B]\n';
    const of = (line: string) =>
      format(diagram(`${table}${line}\n`))
        .split('\n')
        .at(-2);
    expect(of('a."Row 1"->b')).toBe('a."Row 1" -> b');
    expect(of('a.id#1 "x" -> "y" b : z')).toBe('a.id "x" -> "y" b : z');
    expect(of('b 1--0..* a.id#2')).toBe('b 1--0..* a.id#2');
    // 型まで書いても、どの列か分かれば読む
    expect(of('b -> a."id: int"')).toBe('b -> a.id#2');
    expect(of('b -> a._')).toBe('b -> a._');
    expect(of('b -> a."\\"x\\" #2"')).toBe('b -> a."\\"x\\" #2"');

    const errors = (line: string) =>
      parse(`${table}${line}\n`).errors.map(({ start, end, message, fix }) => [
        line.slice(start, end),
        message,
        fix,
      ]);
    expect(errors('a.nothing -> b')).toEqual([
      ['nothing', t().undefinedColumn('nothing', 'a', undefined), undefined],
    ]);
    expect(errors('b -> a."Raw 1"')).toEqual([
      ['"Raw 1"', t().undefinedColumn('"Raw 1"', 'a', '"Row 1"'), '"Row 1"'],
    ]);
    expect(errors('a.id#3 -> b')).toHaveLength(1);
    expect(errors('b.id -> a')).toEqual([['id', t().notTable('b'), undefined]]);
    expect(errors('a.id -(o- b')).toEqual([['id', t().jointColumn, undefined]]);
    expect(errors('c.id -> b')).toEqual([['c', t().undefinedId('c'), undefined]]);
    for (const line of ['?.id -> b', 'a. -> b', 'a.id [x]'])
      expect(errors(line).map((e) => e[1])).toEqual([t().unreadableLine]);
  });

  // @verifies SPEC-DSL-024 SPEC-EXT-022 SPEC-PAT-049
  it('UT-COL-02 書いた列の行につながり、取り出すと同じテキストになり、保存しても変わらない', () => {
    expect(ends(xml)).toEqual(['orders/user_id: int > users/id', 'orders/agent_id > users/id']);
    const out = extract(xml);
    expect(out).toMatchObject({ xml, hidden: 0 });
    expect(edgesOf(out.text)).toEqual(edgesOf(TEXT));
    expect(save(out.text, xml, out.text)).toMatchObject({ text: out.text, xml, warnings: [] });
    expect(save(out.text, xml)).toMatchObject({ text: out.text, xml, warnings: [] });
    // 行の中の欄につながる線も、その列として読む
    const file = DrawioFile.parse(xml);
    const row = file.children('orders')[1]?.id ?? '';
    const inner = xml.replace(`source="${row}"`, `source="${file.children(row)[1]?.id}"`);
    expect(inner).not.toBe(xml);
    expect(extract(inner).text).toBe(out.text);
  });

  // @verifies SPEC-PUL-021 SPEC-PAT-049
  it('UT-COL-03 前の版のテキストには列が足され、線は表につなぎ替わらない', () => {
    const old = TEXT.replace(/(orders|users)\.\w+/g, '$1');
    for (const base of [old, undefined]) {
      const out = save(old, xml, base);
      expect(out).toMatchObject({ text: TEXT, xml, warnings: [] });
    }
    // 取り込まずに反映しても、線は動かさない
    expect(patch(xml, diagram(old), diagram(old))).toMatchObject({ xml, changed: false });
    expect(patch(xml, diagram(old))).toMatchObject({ xml, changed: false });
    // 前の版のテキストを変えて保存しても、ほかの線は変わらない
    const labeled = save(old.replace('注文する', '買う'), xml, old);
    expect(labeled.text).toBe(TEXT.replace('注文する', '買う'));
    expect(labeled.xml).toBe(xml.replace('注文する', '買う'));
  });

  // @verifies SPEC-PAT-049
  it('UT-COL-04 列を書き換えると、つなぐ行だけが変わり、見た目とラベルは残る', () => {
    const styled = xml.replace(/style="edgeStyle/g, 'style="strokeColor=#ff0000;edgeStyle');
    const base = extract(styled).text;
    const edit = (from: string, to: string) => save(base.replace(from, to), styled, base);
    const moved = edit('orders.user_id 0', 'orders.id 0');
    expect(ends(moved.xml)).toEqual(['orders/id > users/id', 'orders/agent_id > users/id']);
    const look = (text: string) =>
      [...DrawioFile.parse(text).cells.values()]
        .filter((c) => c.isEdge)
        .map((c) => [c.id, c.label, c.style]);
    expect(look(moved.xml)).toEqual(look(styled));
    expect(moved.warnings).toEqual([]);
    // 列を消すと表そのものに、足すと列につながる
    const bare = edit('orders.agent_id', 'orders');
    expect(ends(bare.xml)[1]).toBe('orders > users/id');
    expect(ends(save(base, bare.xml, bare.text).xml)).toEqual(ends(styled));
    // 足した列に、同じ保存でつなぐ
    const added = save(
      `${base.replace('  FK2 ', '  FK3 shop_id\n  FK2 ')}orders.shop_id -> users.name\n`,
      styled,
      base,
    );
    expect(ends(added.xml)).toEqual([...ends(styled), 'orders/shop_id > users/name: text']);
  });

  // @verifies SPEC-PUL-021 SPEC-PAT-049
  it('UT-COL-05 図で列の名前や順を変えると、線は同じ行のまま、矢印の行の列名も変わる', () => {
    const renamed = save(TEXT, xml.replace('user_id: int', 'customer_id: int'), TEXT);
    expect(renamed.text).toBe(TEXT.replaceAll('user_id', 'customer_id'));
    expect(ends(renamed.xml)[0]).toBe('orders/customer_id: int > users/id');
    // 上に同じ名前の列ができると、順が付く
    const twice = save(TEXT, xml.replace('value="agent_id"', 'value="user_id"'), TEXT);
    expect(edgesOf(twice.text)[1]).toBe('orders.user_id#2 --0..1 users.id');
    // 図でつなぎ替える
    const file = DrawioFile.parse(xml);
    const rows = file.children('users').map((c) => c.id);
    const other = xml.replace(`target="${rows[0]}"`, `target="${rows[1]}"`);
    expect(save(TEXT, other, TEXT)).toMatchObject({
      text: TEXT.replace('users.id :', 'users.name :'),
      xml: other,
      warnings: [],
    });
  });

  // @verifies SPEC-PUL-021 SPEC-PAT-049
  it('UT-COL-06 テキストと図で別々に変えても、線は同じ行につながったままになる', () => {
    const mine = TEXT.replaceAll('user_id', 'buyer_id');
    // テキストで列の名前を変え、図でラベルを変える
    const label = save(mine, xml.replace('注文する', '買う'), TEXT);
    expect(label).toMatchObject({ text: mine.replace('注文する', '買う'), warnings: [] });
    expect(ends(label.xml)[0]).toBe('orders/buyer_id: int > users/id');
    // テキストで名前を変えた列に、図で線を足す
    const row = DrawioFile.parse(xml).children('orders')[1]?.id;
    const line = `<mxCell id="x" style="html=1;" edge="1" parent="1" source="${row}" target="users"><mxGeometry relative="1" as="geometry" /></mxCell>`;
    const added = save(mine, xml.replace('</root>', `${line}</root>`), TEXT);
    expect(added.text).toBe(`${mine}orders.buyer_id -> users\n`);
    // 図でその線をほかの列へ動かしても、名前を変えただけなら食い違いではない
    const agent = DrawioFile.parse(xml).children('orders')[2]?.id;
    const moved = save(mine, xml.replace(`source="${row}"`, `source="${agent}"`), TEXT);
    expect(edgesOf(moved.text)[0]).toBe('orders.agent_id 0..*--1 users.id : 注文する');
    expect(moved.warnings).toEqual([]);
    // 両方で違う列に動かしたら、テキストを使って知らせる
    const both = save(
      TEXT.replace('orders.user_id 0', 'orders.id 0'),
      xml.replace(`source="${row}"`, `source="${agent}"`),
      TEXT,
    );
    expect(edgesOf(both.text)[0]).toContain('orders.id 0');
    expect(both.warnings).toEqual([t().bothChanged('orders.id 0..*--1 users.id', 'source')]);
    expect(ends(both.xml)[0]).toBe('orders/id > users/id');
  });

  // @verifies SPEC-PAT-049 SPEC-PUL-021
  it('UT-COL-07 列を消すときは、テキストでは矢印も直し、図で消した列の線は表に残る', () => {
    const cut = TEXT.replace('  FK2 agent_id\n', '');
    expect(parse(cut).errors.map((e) => e.message)).toEqual([
      t().undefinedColumn('agent_id', 'orders', undefined),
    ]);
    const fixed = save(cut.replace('orders.agent_id', 'orders'), xml, TEXT);
    expect(ends(fixed.xml)).toEqual(['orders/user_id: int > users/id', 'orders > users/id']);
    // 図で行が消え、線が宙に浮いた
    const file = DrawioFile.parse(xml);
    const row = file.children('orders')[2];
    if (row) file.remove(row);
    const gone = save(TEXT, file.serialize(), TEXT);
    expect(gone.text).toContain('FK1 user_id');
    expect(gone.text).not.toContain('agent_id');
    expect(parse(gone.text).errors).toEqual([]);
    expect(gone.warnings).toEqual([]);
    // 図で表の形が崩れると、行そのものにつながる矢印になる
    const box = `<mxCell id="z" value="Z" style="html=1;" vertex="1" parent="orders"><mxGeometry width="9" height="9" as="geometry" /></mxCell>`;
    const broken = save(TEXT, xml.replace('</root>', `${box}</root>`), TEXT);
    expect(broken.text).toContain('group orders');
    expect(broken.text).not.toMatch(/orders\./);
    expect(broken.warnings).toEqual([]);
  });

  // @verifies SPEC-PAT-049
  it('UT-COL-08 同じ 2 つの表の間に線が何本あっても、変えた線だけが変わる', () => {
    const swapped = TEXT.replace('orders.user_id', 'orders.X')
      .replace('orders.agent_id', 'orders.user_id')
      .replace('orders.X', 'orders.agent_id');
    const out = save(swapped, xml, TEXT);
    const edges = [...DrawioFile.parse(out.xml).cells.values()].filter((c) => c.isEdge);
    // ラベルのある線は、ラベルで見分ける
    expect(edges.map((c) => c.label)).toEqual(['注文する', '']);
    expect(ends(out.xml)).toEqual(['orders/agent_id > users/id', 'orders/user_id: int > users/id']);
    // 1 本消す
    const one = TEXT.replace(/orders\.user_id .*\n/, '');
    expect(ends(save(one, xml, TEXT).xml)).toEqual(['orders/agent_id > users/id']);
    // 矢印を変える
    const arrow = save(TEXT.replaceAll(/(0\.\.\*)?--(1|0\.\.1)/g, '->'), xml, TEXT);
    expect(ends(arrow.xml)).toEqual(ends(xml));
  });

  // @verifies SPEC-VSC-029
  it('UT-COL-09 「表.」の後に列の候補を出し、書きかけの列を置き換える', () => {
    const text = `${TABLES.replace('name: text', 'Full name')}orders.us -> users."Fu\n0 -> users.\nb.x -> c\n`;
    const line = text.split('\n').findIndex((l) => l.startsWith('orders.us'));
    const at = (column: number, row = line) => completeId(text, row, column);
    expect(at(9)).toMatchObject({ start: 7, end: 9, nodes: [] });
    expect(at(9)?.columns).toEqual([
      { ref: 'id', member: 'PK id' },
      { ref: 'user_id', member: 'FK1 user_id: int' },
      { ref: 'agent_id', member: 'FK2 agent_id' },
    ]);
    expect(at(7)).toMatchObject({ start: 7, end: 9 });
    expect(at(22)).toMatchObject({ start: 19, end: 22 });
    expect(at(22)?.columns?.map((c) => c.ref)).toEqual(['id', '"Full name"']);
    // 表でなければ出さない。多重度の途中でも出さない
    expect(at(3, line + 2)).toBeUndefined();
    expect(completeId('orders 0.', 0, 9)).toBeUndefined();
  });

  // @verifies SPEC-VSC-030
  it('UT-COL-10 列の行と矢印のどちらからも、定義への移動と名前の変更が働く', () => {
    const lines = TEXT.split('\n');
    const row = lines.indexOf('  FK1 user_id: int');
    const arrow = lines.findIndex((l) => l.startsWith('orders.user_id'));
    const places = mentionsAt(TEXT, arrow, 9);
    expect(places.map((m) => [m.id, m.line, m.start, m.isDefinition])).toEqual([
      ['user_id', row, 6, true],
      ['user_id', arrow, 7, false],
    ]);
    expect(mentionsAt(TEXT, row, 8)).toEqual(places);
    // id の側は、今までどおり表を指す
    expect(mentionsAt(TEXT, arrow, 3).every((m) => m.id === 'orders')).toBe(true);
    const rename = (text: string, line: number, column: number, name: string) => {
      const out = text.split('\n');
      const edits = renameColumn(text, line, column, name) ?? [];
      for (const e of edits.sort((a, b) => b.start - a.start)) {
        const raw = out[e.line] as string;
        out[e.line] = raw.slice(0, e.start) + e.text + raw.slice(e.end);
      }
      return out.join('\n');
    };
    expect(rename(TEXT, arrow, 9, 'buyer_id')).toBe(TEXT.replaceAll('user_id', 'buyer_id'));
    const spaced = rename(TEXT, row, 8, 'the buyer');
    expect(edgesOf(spaced)[0]).toBe('orders."the buyer" 0..*--1 users.id : 注文する');
    expect(diagram(spaced).edges).toHaveLength(2);
    // 同じ名前になると、下の列に順を付ける。離すと、付けた順を外す
    const twice = rename(TEXT, lines.indexOf('  FK2 agent_id'), 8, 'user_id');
    expect(edgesOf(twice)[1]).toBe('orders.user_id#2 --0..1 users.id');
    expect(edgesOf(rename(twice, row, 8, 'x')).map((l) => l.split(' ')[0])).toEqual([
      'orders.x',
      'orders.user_id',
    ]);
    // 名前を変えて保存しても、線は同じ行につながったまま
    const saved = save(rename(TEXT, row, 8, 'buyer_id'), xml, TEXT);
    expect(ends(saved.xml)[0]).toBe('orders/buyer_id: int > users/id');
    for (const bad of ['', '}', '# x', 'a\nb'])
      expect(renameColumn('a [A] @table {\n  b\n}\n', 1, 2, bad), bad).toEqual([]);
    expect(renameColumn(TEXT, arrow, 3, 'x')).toBeUndefined();
  });

  // @verifies SPEC-DSL-024 SPEC-PUL-021
  it('UT-COL-11 整形、端のラベルの取り込み、図との比較でも、列を端の一部として扱う', () => {
    const text = `${TABLES}\norders.user_id  ->  users."name" : a: b\norders -> users.id\n`;
    expect(edgesOf(alignText(text))).toEqual([
      'orders.user_id -> users."name" : a: b',
      'orders -> users.id',
    ]);
    const label =
      '<mxCell id="l" value="多" style="edgeLabel;html=1;" vertex="1" connectable="0" parent="EDGE"><mxGeometry x="-0.9" relative="1" as="geometry" /></mxCell>';
    const edge = [...DrawioFile.parse(xml).cells.values()].find((c) => c.isEdge)?.id ?? '';
    const figure = xml.replace('</root>', `${label.replace('EDGE', edge)}</root>`);
    expect(edgesOf(save(TEXT, figure, TEXT).text)[0]).toBe(
      'orders.user_id "多" 0..*--1 users.id : 注文する',
    );
    expect(compareBook(xml, TEXT)).toEqual([]);
    const differs = compareBook(xml, TEXT.replace('orders.agent_id', 'orders'));
    expect(differs.map((d) => d.message)).toEqual([
      t().different('orders --0..1 users.id', 'source', 'orders', 'orders.agent_id'),
    ]);
  });

  // @verifies SPEC-EXT-022
  it('UT-COL-12 畳んだ図形の先の列が図で隠れても、表のまま読む', () => {
    const text = 'a [A]  @collapsed\nb [B]  @table {\n  id\n  x\n}\n\na -> b.x\n';
    const figure = draw(text);
    expect(DrawioFile.parse(figure).children('b')[1]?.isVisible).toBe(false);
    expect(extract(figure).text).toContain('a -> b.x\n');
    expect(diagram(extract(figure).text).nodes[1]?.members).toEqual(['id', 'x']);
  });
});
