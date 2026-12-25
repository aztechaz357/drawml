import { describe, expect, it } from 'vitest';
import { DrawioFile } from '../../src/core/drawio';
import { RenameHistory } from '../../src/core/history';
import { patchBook, pullBook } from '../../src/core/pages';
import { parse } from '../../src/core/parser';
import { patch } from '../../src/core/patch';
import { pull } from '../../src/core/pull';
import { mentions, mentionsAt } from '../../src/core/rename';

const TEXT = `client [Web]
group back [Backend] {
  api [API]
  db  [DB]
}
client -> api : HTTPS
api -> db
`;
const BASE = patch('', parse(TEXT).diagram).xml.replace(
  'id="db" value="DB" style="',
  '$&fillColor=#ff0000;',
);

/** 保存したときと同じ順に、取り込みと反映をする。 */
const save = (text: string, xml = BASE, base = TEXT, asked: [string, string][] = []) => {
  const pulled = pull(xml, text, base, false, new Map(asked));
  const next = patch(pulled.xml, parse(pulled.text).diagram, parse(pulled.base).diagram);
  const { warnings } = next;
  return { text: pulled.text, xml: next.xml, warnings: [...pulled.conflicts, ...warnings] };
};
const rename = (xml: string, ...pairs: [string, string][]) =>
  pairs.reduce((x, [a, b]) => x.replaceAll(`="${a}"`, `="${b}"`), xml);

describe('id の書き換え', () => {
  // @verifies SPEC-PAT-022
  it('UT-REN-01 id を変えても、位置・見た目・つながる線が残る', () => {
    const text = TEXT.replace('db  [DB]', 'orders [DB]').replace('-> db', '-> orders');
    expect(save(text)).toEqual({ text, xml: rename(BASE, ['db', 'orders']), warnings: [] });
    // 形や矢印を同時に変えても、残りは保つ
    const more = save(
      text.replace('[DB]', '[DB] @cylinder').replace('api -> orders', 'api --> orders'),
    );
    const cell = DrawioFile.parse(more.xml).cells.get('orders');
    expect(cell?.rect).toEqual(DrawioFile.parse(BASE).cells.get('db')?.rect);
    expect(cell?.style).toMatch(/cylinder.*fillColor=#ff0000/);
  });

  // @verifies SPEC-PAT-022
  it('UT-REN-02 グループの id を変えても、中身ごと残る。中身と同時に変えてもよい', () => {
    const group = TEXT.replace('group back', 'group server');
    expect(save(group).xml).toBe(rename(BASE, ['back', 'server']));
    const both = group.replace('api [API]', 'gateway [API]').replaceAll(/\bapi\b/g, 'gateway');
    expect(save(both).xml).toBe(rename(BASE, ['back', 'server'], ['api', 'gateway']));
  });

  // @verifies SPEC-PAT-022
  it('UT-REN-03 同じラベルが複数あれば順に対応させ、数が合わなければ別のものとする', () => {
    const text = 'a [X]\nb [X]\nc [Y]\n';
    const xml = patch('', parse(text).diagram).xml;
    expect(save('p [X]\nq [X]\nc [Y]\n', xml, text).xml).toBe(rename(xml, ['a', 'p'], ['b', 'q']));
    const fewer = DrawioFile.parse(save('p [X]\nc [Y]\n', xml, text).xml);
    expect([...fewer.cells.keys()].sort()).toEqual(['0', '1', 'c', 'p']);
  });

  // @verifies SPEC-PAT-022
  it('UT-REN-10 ラベルがなければ、形も同じときだけ同じ図形とみなす', () => {
    const text = 'a [] @cylinder\nb [B]\n';
    const xml = patch('', parse(text).diagram).xml.replace('style="', '$&fillColor=#ff0000;');
    expect(save('p [] @cylinder\nb [B]\n', xml, text).xml).toBe(rename(xml, ['a', 'p']));
    const other = save('p [] @ellipse\nb [B]\n', xml, text).xml;
    expect(DrawioFile.parse(other).cells.has('a')).toBe(false);
    expect(DrawioFile.parse(other).cells.get('p')?.style).not.toContain('fillColor=#ff0000');
  });

  // @verifies SPEC-PAT-022
  it('UT-REN-04 ラベルか所属も変えたら、別のものとする', () => {
    for (const line of ['orders [Orders]\n}', '}\norders [DB]']) {
      const text = TEXT.replace('db  [DB]\n}', line).replace('-> db', '-> orders');
      const { cells } = DrawioFile.parse(save(text).xml);
      expect(cells.has('db')).toBe(false);
      expect(cells.get('orders')?.style).not.toContain('#ff0000');
    }
  });

  // @verifies SPEC-PAT-022
  it('UT-REN-05 同時に図で変えたラベルや、図で消したことも取り込む', () => {
    const text = TEXT.replace('db  [DB]', 'orders [DB]').replace('-> db', '-> orders');
    const labeled = save(text, BASE.replace('value="DB"', 'value="Aurora"'));
    expect(labeled.text).toBe(text.replace('[DB]', '[Aurora]'));
    expect(labeled.xml).toContain('id="orders" value="Aurora"');

    const file = DrawioFile.parse(BASE);
    for (const c of [...file.cells.values()]) {
      if (c.id === 'db' || c.ref('target') === 'db') file.remove(c);
    }
    const removed = save(text, file.serialize());
    expect(removed.text).not.toContain('orders');
    expect(removed.xml).not.toContain('orders');
  });

  // @verifies SPEC-PAT-022
  it('UT-REN-06 テキストが保存前なら、図の id を変えない', () => {
    const text = TEXT.replace('db  [DB]', 'orders [DB]').replace('-> db', '-> orders');
    expect(pull(BASE, text, TEXT, true).xml).toBe(BASE);
    const added = BASE.replace(
      '</root>',
      '<mxCell id="sXNEuXzzyyvOhFIzrWbD-20" value="DB" parent="1" vertex="1"><mxGeometry width="9" height="9" as="geometry"/></mxCell></root>',
    ).replace('value="DB"', 'value="Aurora"');
    const draft = pull(added, text, TEXT, true);
    const ids = [...draft.xml.matchAll(/<mxCell id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('db');
    expect(draft.text).toContain('orders [Aurora]');
    // 続けて保存すると、名前の変更として反映される
    const saved = save(draft.text, draft.xml, draft.base);
    expect(saved.warnings).toEqual([]);
    expect(saved.xml).toContain('id="orders" value="Aurora"');
    expect(saved.xml).not.toContain('id="db"');
  });

  // @verifies SPEC-PAT-022
  it('UT-REN-07 新しい id が図で使われていたら、id を重複させない', () => {
    const edge = [...DrawioFile.parse(BASE).cells.values()].find((c) => c.isEdge)?.id as string;
    const text = TEXT.replace('db  [DB]', `${edge} [DB]`).replace('-> db', `-> ${edge}`);
    const { xml, warnings } = save(text);
    expect(xml.split(`id="${edge}"`).length).toBe(2);
    expect(warnings.length).toBeGreaterThan(0);
  });

  // @verifies SPEC-VSC-011
  it('UT-REN-08 定義・矢印・グループの中の id を見つけ、ラベルとコメントは除く', () => {
    const text =
      '# a\na [a]\r\n  b[a @x] @rect\ngroup g [a] {\n  a\n}\na->b : a\ngroup group {\n}\n?? a';
    expect(mentions(text).map((m) => `${m.id}:${m.line}:${m.start}`)).toEqual([
      'a:1:0',
      'b:2:2',
      'g:3:6',
      'a:4:2',
      'a:6:0',
      'b:6:3',
      'group:7:6',
    ]);
  });

  // @verifies SPEC-VSC-015
  it('UT-REN-09 カーソルの id が書かれたところを、定義と参照を分けて、同じページから集める', () => {
    const text = `=== P
a [A]
b [B]
group g [G] {
  a
}
a -> b : a
# a
=== Q
a [別の A]
a -> 未定義`;
    const at = (line: number, column: number) =>
      mentionsAt(text, line, column).map(
        (m) => `${m.line}:${m.start}${m.isDefinition ? ' 定義' : ''}`,
      );
    const a = ['1:0 定義', '4:2', '6:0'];
    // 定義・グループの中・矢印の端のどれからでも同じ。id の直後にカーソルがあってもよい
    for (const [line, column] of [
      [1, 0],
      [1, 1],
      [4, 2],
      [6, 1],
    ] as const) {
      expect(at(line, column)).toEqual(a);
    }
    expect(at(6, 5)).toEqual(['2:0 定義', '6:5']);
    expect(at(3, 6)).toEqual(['3:6 定義']);
    expect(at(9, 0)).toEqual(['9:0 定義', '10:0']);
    expect(at(10, 6)).toEqual(['10:5']);
    // ラベル・コメント・見出し
    for (const [line, column] of [
      [1, 3],
      [6, 9],
      [7, 2],
      [0, 4],
      [99, 0],
    ] as const) {
      expect(at(line, column)).toEqual([]);
    }
  });

  const cellOf = (xml: string, id: string) => DrawioFile.parse(xml).cells.get(id);

  // @verifies SPEC-PAT-042
  it('UT-REN-11 F2 で変えた id は、ラベルと所属も変えても、位置・見た目・線が残る', () => {
    const bent = BASE.replace(
      /(target="db"[\s\S]*?<mxGeometry relative="1" as="geometry")\s*\/>/,
      '$1><Array as="points"><mxPoint x="333" y="222" /></Array></mxGeometry>',
    );
    expect(bent).not.toBe(BASE);
    const text = TEXT.replace('db  [DB]', 'orders [注文 DB]').replace('-> db', '-> orders');
    const r = save(text, bent, TEXT, [['db', 'orders']]);
    expect(r).toEqual({
      text,
      xml: rename(bent, ['db', 'orders']).replace('value="DB"', 'value="注文 DB"'),
      warnings: [],
    });
    // 所属も変えたときは、ページの上での位置を保つ
    const out = TEXT.replace('  db  [DB]\n}', '}\norders [注文 DB]').replace('-> db', '-> orders');
    const moved = DrawioFile.parse(save(out, bent, TEXT, [['db', 'orders']]).xml);
    const [was, now] = [DrawioFile.parse(bent), moved.cells.get('orders')];
    expect(now?.style).toContain('fillColor=#ff0000');
    expect(now && moved.absolute(now)).toEqual(was.absolute(was.cells.get('db') as never));
    // F2 を使っていなければ、別のものとする
    expect(cellOf(save(text, bent).xml, 'orders')?.style).not.toContain('#ff0000');
  });

  const NEWCOMER =
    '<mxCell id="orders" value="図で足した" style="html=1;fillColor=#00ff00;" parent="1" vertex="1"><mxGeometry x="700" y="700" width="90" height="50" as="geometry"/></mxCell></root>';

  // @verifies SPEC-PAT-042
  it('UT-REN-12 新しい id が図で使われていたら、どちらの図形も残す', () => {
    const text = TEXT.replace('db  [DB]', 'orders [注文 DB]').replace('-> db', '-> orders');
    const r = save(text, BASE.replace('</root>', NEWCOMER), TEXT, [['db', 'orders']]);
    expect(cellOf(r.xml, 'orders')?.style).toContain('#ff0000');
    expect(cellOf(r.xml, 'orders')?.label).toBe('注文 DB');
    expect(cellOf(r.xml, 'orders_2')).toMatchObject({ label: '図で足した' });
    expect(cellOf(r.xml, 'orders_2')?.rect).toMatchObject({ x: 700, y: 700 });
    expect(r.text).toContain('orders_2 [図で足した]');
    expect(cellOf(r.xml, 'db')).toBeUndefined();
  });

  // @verifies SPEC-PAT-042
  it('UT-REN-13 id の入れ替えと、消した図形の id への変更も、正しい図形に反映する', () => {
    const text = 'a [A]\nb [B]\n';
    const xml = patch('', parse(text).diagram).xml;
    const [a, b] = [cellOf(xml, 'a')?.rect, cellOf(xml, 'b')?.rect];
    const swapped = save('b [A1]\na [B1]\n', xml, text, [
      ['a', 'b'],
      ['b', 'a'],
    ]);
    expect(cellOf(swapped.xml, 'b')).toMatchObject({ label: 'A1', rect: a });
    expect(cellOf(swapped.xml, 'a')).toMatchObject({ label: 'B1', rect: b });
    const reused = save('b [A1]\n', xml, text, [['a', 'b']]);
    expect([...DrawioFile.parse(reused.xml).cells.keys()].sort()).toEqual(['0', '1', 'b']);
    expect(cellOf(reused.xml, 'b')).toMatchObject({ label: 'A1', rect: a });
    // 名前を譲った図形を消しても、譲られたほうは残る
    const gone = save('b [A1]\n', xml, text, [
      ['b', 'c'],
      ['a', 'b'],
    ]);
    expect(cellOf(gone.xml, 'b')).toMatchObject({ label: 'A1', rect: a });
    // 今のテキストや前回になければ、使わない
    expect(save(text, xml, text, [['a', 'z']]).xml).toBe(xml);
    expect(save(text, xml, text, [['z', 'a']]).xml).toBe(xml);
  });

  // @verifies SPEC-PAT-042
  it('UT-REN-14 保存前は図の id を変えず、続けて保存すると反映する', () => {
    const text = TEXT.replace('db  [DB]', 'orders [注文 DB]').replace('-> db', '-> orders');
    const asked = new Map([['db', 'orders']]);
    expect(pull(BASE, text, TEXT, true, asked).xml).toBe(BASE);
    const draft = pull(BASE.replace('</root>', NEWCOMER), text, TEXT, true, asked);
    expect(cellOf(draft.xml, 'db')).toBeDefined();
    expect(cellOf(draft.xml, 'orders')).toBeUndefined();
    const r = save(draft.text, draft.xml, draft.base, [['db', 'orders']]);
    expect(r.warnings).toEqual([]);
    expect(cellOf(r.xml, 'orders')?.style).toContain('#ff0000');
    expect(cellOf(r.xml, 'orders_2')?.style).toContain('#00ff00');
  });

  /** テキストを順に変えていく。rename は F2。 */
  function session(first: string) {
    const log = new RenameHistory(first);
    let text = first;
    const set = (next: string, isHistory = false) => {
      text = next;
      log.changed(text, isHistory);
    };
    return {
      log,
      set,
      get text() {
        return text;
      },
      rename(line: number, column: number, to: string) {
        const found = mentionsAt(text, line, column);
        log.ask(text, found, to);
        const lines = text.split('\n');
        for (const m of [...found].reverse()) {
          const raw = lines[m.line] as string;
          lines[m.line] = raw.slice(0, m.start) + to + raw.slice(m.start + m.id.length);
        }
        set(lines.join('\n'));
      },
      get renames() {
        return [...log.renames()].map(([page, ids]) => [page, Object.fromEntries(ids)]);
      },
    };
  }

  // @verifies SPEC-VSC-024
  it('UT-REN-15 続けて変えた名前をつなぎ、元に戻した変更は使わない', () => {
    const s = session('api [API]\nb [B]\napi -> b\n');
    s.rename(0, 0, 'service');
    const middle = s.text;
    s.rename(0, 0, 'orders');
    const last = s.text;
    expect(s.renames).toEqual([[0, { api: 'orders' }]]);
    s.set(middle, true);
    expect(s.renames).toEqual([[0, { api: 'service' }]]);
    s.set('api [API]\nb [B]\napi -> b\n', true);
    expect(s.renames).toEqual([]);
    s.set(middle, true);
    s.set(last, true);
    expect(s.renames).toEqual([[0, { api: 'orders' }]]);
    // 切り取って貼る間も、忘れない
    s.set('b [B]\n');
    s.set('b [B]\norders [注文]\n');
    expect(s.renames).toEqual([[0, { api: 'orders' }]]);
    // 手で元の名前に戻しても、元に戻したのと同じ
    s.set('api [注文]\nb [B]\n');
    expect(s.renames).toEqual([]);
    s.set('orders [注文]\nb [B]\n');
    expect(s.renames).toEqual([]);
    // 捨てたことを元に戻すと、名前の変更も戻る
    s.set(last, true);
    expect(s.renames).toEqual([[0, { api: 'orders' }]]);
    // F2 で元の名前に戻す
    const t = session('a [A]\n');
    t.rename(0, 0, 'x');
    t.rename(0, 0, 'a');
    expect(t.renames).toEqual([]);
  });

  // @verifies SPEC-VSC-024
  it('UT-REN-16 保存した後で元に戻しても図形が残り、手で書いた同じ名前は別のものとする', () => {
    const first = 'a [A]\n';
    const s = session(first);
    s.rename(0, 0, 'x');
    s.log.sync(s.log.mark());
    expect(s.renames).toEqual([]);
    s.set(first, true);
    expect(s.renames).toEqual([[0, { x: 'a' }]]);
    s.set('x [A]\n', true);
    expect(s.renames).toEqual([]);
    s.set('a [別]\n');
    expect(s.renames).toEqual([]);
    // そろえている間に変えた名前は、次にそろえるまで残す
    const t = session(first);
    t.rename(0, 0, 'x');
    const mark = t.log.mark();
    t.rename(0, 0, 'y');
    t.log.sync(mark);
    expect(t.renames).toEqual([[0, { x: 'y' }]]);
  });

  // @verifies SPEC-VSC-024
  it('UT-REN-19 空いた id を別の図形に使っても、取り違えない', () => {
    // 手で足した a は、前回の図にはない
    const s = session('a [A]\nb [B]\n');
    s.rename(0, 0, 'x');
    s.set(`${s.text}a [新]\n`);
    s.rename(2, 0, 'y');
    expect(s.renames).toEqual([[0, { a: 'x' }]]);
    // 続けて変えた途中の名前がなくなっても、元に戻したとはみなさない
    const t = session('a [A]\nb [B]\n');
    t.rename(0, 0, 'x');
    t.set(`${t.text}a [新]\n`);
    t.rename(0, 0, 'y');
    t.set(t.text.replace('[B]', '[B2]'));
    expect(t.renames).toEqual([[0, { a: 'y' }]]);
    // 名前を変えてから消した図形の id を、別の図形に付ける
    const u = session('a [A]\nb [B]\n');
    u.rename(0, 0, 'x');
    u.set('b [B]\n');
    u.rename(0, 0, 'x');
    expect(u.renames).toEqual([[0, { b: 'x' }]]);
    // そろえ終わった変更は、もうたどらない
    const v = session('a [A]\n');
    v.rename(0, 0, 'x');
    v.log.sync(v.log.mark());
    v.set(`${v.text}a [新]\n`);
    v.log.sync(v.log.mark());
    v.rename(1, 0, 'y');
    expect(v.renames).toEqual([[0, { a: 'y' }]]);
    v.log.sync(v.log.mark());
    expect(v.renames).toEqual([]);
  });

  // @verifies SPEC-VSC-024 SPEC-PAT-042
  it('UT-REN-17 ページごとに覚え、見出しの変更にも付いていく', () => {
    const base = '=== P\na [A]\nk [K]\n\n=== Q\na [A]\nk [K]\n';
    const xml = patchBook('', base).xml;
    const s = session(base);
    s.rename(5, 0, 'x');
    expect(s.renames).toEqual([[1, { a: 'x' }]]);
    s.set(s.text.replace('x [A]', 'x [変えた]'));
    s.set(s.text.replace('=== Q', '=== R'));
    expect(s.renames).toEqual([[1, { a: 'x' }]]);
    const pulled = pullBook(xml, s.text, base, false, s.log.renames());
    const made = patchBook(pulled.xml, pulled.text, pulled.base).xml;
    expect(made).toBe(
      xml.replace(/<diagram name="Q"[\s\S]*/, (page) =>
        page
          .replace('name="Q"', 'name="R"')
          .replace('id="a"', 'id="x"')
          .replace('value="A"', 'value="変えた"'),
      ),
    );
    s.set(`=== 前\nn [N]\n\n${s.text}`);
    expect(s.renames).toEqual([[2, { a: 'x' }]]);
  });

  // @verifies SPEC-VSC-024
  it('UT-REN-18 保存して続きから使え、取りやめた変更は覚えない', () => {
    const s = session('a [A]\nb [B]\n');
    expect(s.log.save()).toBeUndefined();
    s.rename(0, 0, 'x');
    const saved = JSON.parse(JSON.stringify(s.log.save()));
    const again = new RenameHistory(s.text, saved);
    expect(again.renames()).toEqual(new Map([[0, new Map([['a', 'x']])]]));
    // 確かめる画面で取りやめ、別のところを変えた
    const t = session('a [A]\n');
    t.log.ask(t.text, mentionsAt(t.text, 0, 0), 'x');
    t.set('a [B]\n');
    t.set('x [C]\n');
    expect(t.renames).toEqual([]);
  });
});
