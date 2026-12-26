import { describe, expect, it } from 'vitest';
import { completeId } from '../../src/core/complete';
import { checkBook, extractBook, patchBook, pullBook } from '../../src/core/pages';
import { mentions } from '../../src/core/rename';
import { box, compress, line, wrap } from '../fixtures';

const pageOf = (file: string) => /<diagram[\s\S]*<\/diagram>/.exec(file)?.[0] as string;
const page = (name: string, id: string, ...cells: string[]) =>
  pageOf(wrap(cells.join('\n')))
    .replace('name="Page-1"', `name="${name}"`)
    .replace('id="p1"', `id="${id}"`);
const book = (...pages: string[]) =>
  `<mxfile host="app.diagrams.net">\n  ${pages.join('\n  ')}\n</mxfile>\n`;

const ONE = page(
  '全体',
  'p1',
  box('a', 'A', [40, 40]),
  box('b', 'B', [300, 40]),
  line('e', 'a', 'b'),
);
const TWO = page('A &amp; &quot;B&quot; > C', 'p2', box('a', 'Other', [40, 40]));
const SOURCE = book(ONE, TWO);
const TEXT = '=== 全体\na [A]\nb [B]\n\na -> b\n\n=== A & "B" > C\na [Other]\n';
/** 取り込んでから反映する。拡張機能が保存のたびに行うのと同じ。 */
const sync = (source: string, text: string, base?: string) => {
  const pulled = pullBook(source, text, base);
  expect(checkBook(pulled.text)).toEqual([]);
  const patched = patchBook(pulled.xml, pulled.text, pulled.base);
  return {
    text: pulled.text,
    xml: patched.xml,
    warnings: [...pulled.conflicts, ...patched.warnings],
  };
};

describe('複数ページ', () => {
  // @verifies SPEC-EXT-008 SPEC-PAT-001
  it('UT-PAG-01 すべてのページを名前の見出しで分けて取り出し、変えなければ全ての文字を保つ', () => {
    const out = extractBook(SOURCE);
    expect(out).toMatchObject({ text: TEXT, xml: SOURCE, hidden: 0 });
    expect(sync(SOURCE, TEXT, TEXT)).toEqual({ text: TEXT, xml: SOURCE, warnings: [] });
    // 1 ページだけなら、見出しを付けない
    expect(extractBook(book(ONE)).text).toBe('a [A]\nb [B]\n\na -> b\n');
  });

  // @verifies SPEC-PAT-028
  it('UT-PAG-02 1 つのページを変えても、圧縮されたページを含めて、ほかのページは 1 文字も変わらない', () => {
    const packed = pageOf(compress(wrap(box('z', 'Zip')))).replace('"Page-1"', '"圧縮"');
    const source = book(ONE, TWO, packed);
    const text = `${TEXT}\n=== 圧縮\nz [Zip]\n`;
    const edited = sync(source, text.replace('[Other]', '[Changed]'), text);
    expect(edited.xml).toBe(source.replace('Other', 'Changed'));
    const zip = sync(source, text.replace('[Zip]', '[Zap]'), text);
    expect(zip.xml.startsWith(source.slice(0, source.indexOf(packed)))).toBe(true);
    expect(extractBook(zip.xml).text).toBe(text.replace('[Zip]', '[Zap]'));
  });

  // @verifies SPEC-DSL-013
  it('UT-PAG-03 id はページごとに独立し、書き間違いは元の行で知らせる', () => {
    expect(checkBook('# メモ\n\n=== P\na [A]\n=== P\na [A]\n')).toEqual([]);
    expect(checkBook('=== P\na [A]\n=== Q\nb [B]\na -> b\n')).toMatchObject([
      { line: 5, start: 0, end: 1 },
    ]);
    expect(checkBook('x [X]\n=== P\na [A]\n')).toMatchObject([{ line: 1, start: 0, end: 5 }]);
    expect(checkBook('=== P\ngroup g {\n=== Q\n')).toMatchObject([{ line: 2 }]);
    expect(checkBook('page [Page]\n')).toEqual([]);
  });

  // @verifies SPEC-PAT-029
  it('UT-PAG-04 見出しを足すとページを作り、前の見出しのページの後に入れる', () => {
    const text = TEXT.replace('=== A &', '=== 新しい\nn [New]\n\n=== A &');
    const { xml, warnings } = sync(SOURCE, text, TEXT);
    expect(warnings).toEqual([]);
    expect(xml).toContain(ONE);
    expect(xml).toContain(TWO);
    expect(extractBook(xml).text).toBe(text);
    const ids = [...xml.matchAll(/ id="(p\d|page-\d+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(3);
    // 図がまだないとき
    const made = patchBook('', text);
    expect(extractBook(made.xml).text).toBe(text);
  });

  // @verifies SPEC-PAT-029
  it('UT-PAG-05 見出しごと消すとページを消し、テキストに出ていないものがあるページは残して知らせる', () => {
    const only = TEXT.slice(0, TEXT.indexOf('\n=== A &'));
    expect(sync(SOURCE, only, TEXT)).toMatchObject({ text: only, warnings: [] });
    expect(sync(SOURCE, only, TEXT).xml).toBe(book(ONE));

    const decorated = book(ONE, TWO.replace('</root>', `${box('deco', '')}</root>`));
    const kept = sync(decorated, only, TEXT);
    expect(kept.xml).toBe(decorated);
    expect(kept.warnings).toHaveLength(1);
    // 前回の内容が分からなければ消さない
    expect(sync(SOURCE, only)).toMatchObject({ text: TEXT, xml: SOURCE });
  });

  // @verifies SPEC-PAT-029 SPEC-PUL-010
  it('UT-PAG-06 ページの名前を、テキストからも図からも変えられる', () => {
    const renamed = TEXT.replace('=== 全体', '=== 概要 <1>');
    const xml = SOURCE.replace('name="全体"', 'name="概要 &lt;1&gt;"');
    expect(sync(SOURCE, renamed, TEXT)).toEqual({ text: renamed, xml, warnings: [] });
    expect(sync(xml, TEXT, TEXT)).toEqual({ text: renamed, xml, warnings: [] });
    const mine = TEXT.replace('=== 全体', '=== 別名');
    const both = sync(xml, mine, TEXT);
    expect(both.text).toBe(mine);
    expect(both.warnings).toHaveLength(1);
  });

  // @verifies SPEC-PUL-010
  it('UT-PAG-07 図で足したページと消したページを、コメントを残して取り込む', () => {
    const text = `# 先頭のメモ\r\n${TEXT.replace('a [A]', '# メモ\na [A]').replaceAll('\n', '\r\n')}`;
    const third = page('追加', 'p3', box('sXNEuabcdefghijklmno-1', 'New Box'));
    const added = sync(book(ONE, third, TWO), text, text);
    expect(added.text).toBe(
      text.replace('=== A &', '=== 追加\r\nnew_box [New Box]\r\n\r\n=== A &'),
    );
    expect(added.warnings).toEqual([]);

    const removed = sync(book(TWO), text, text);
    expect(removed.text).toBe('# 先頭のメモ\r\n=== A & "B" > C\r\na [Other]\r\n');
    const mine = text.replace('b [B]', 'b [Mine]');
    const kept = sync(book(TWO), mine, text);
    expect(kept.text).toBe(mine);
    expect(kept.warnings).toHaveLength(1);
    expect(extractBook(kept.xml).text).toContain('b [Mine]');
  });

  // @verifies SPEC-PUL-010
  it('UT-PAG-08 テキストで消したページを図でも変えていたら、消さずに戻して知らせる', () => {
    const only = TEXT.slice(0, TEXT.indexOf('\n=== A &'));
    const out = sync(SOURCE.replace('Other', 'Edited'), only, TEXT);
    expect(out.text).toBe(TEXT.replace('Other', 'Edited'));
    expect(out.xml).toContain('Edited');
    expect(out.warnings).toHaveLength(1);
  });

  // @verifies SPEC-DSL-013 SPEC-PUL-010
  it('UT-PAG-09 見出しのないテキストにも、図のほかのページを見出しと一緒に取り込む', () => {
    const old = 'a [A]\nb [B]\n\na -> b\n';
    const all = { text: TEXT, xml: SOURCE, warnings: [] };
    expect(sync(SOURCE, old, old)).toEqual(all);
    expect(sync(SOURCE, old)).toEqual(all);
    const crlf = (text: string) => text.replaceAll('\n', '\r\n');
    expect(sync(SOURCE, crlf(old), old).text).toBe(crlf(TEXT));
    // 1 ページだけなら、見出しを付けない
    expect(sync(book(ONE), old, old)).toEqual({ text: old, xml: book(ONE), warnings: [] });
    const edited = sync(SOURCE, `# メモ\n${old.replace('[B]', '[Bee]')}`, old);
    expect(edited.text).toBe(TEXT.replace('a [A]', '# メモ\na [A]').replace('[B]', '[Bee]'));
    expect(edited.xml).toBe(SOURCE.replace('value="B"', 'value="Bee"'));
    // 書きかけなら、図のページは変えない
    const draft = pullBook(SOURCE, old.replace('[B]', '[Bee]'), old, true);
    expect(draft.text).toBe(TEXT.replace('[B]', '[Bee]'));
    expect(draft.xml).toBe(SOURCE);
    expect(sync(SOURCE, `=== 全体\n${old}`, old)).toEqual(all);
    // 見出しを消しても、ほかのページは消さない
    expect(sync(SOURCE, old, TEXT)).toEqual(all);
  });

  // @verifies SPEC-PUL-010
  it('UT-PAG-10 同じ名前のページを取り違えない', () => {
    const text = '=== P\na [A]\n\n=== P\nz [Z]\n';
    const [first, second] = [page('P', 'p1', box('a', 'A')), page('P', 'p2', box('z', 'Z'))];
    expect(sync(book(first, second), text.slice(text.lastIndexOf('===')), text).xml).toBe(
      book(second),
    );
    expect(sync(book(second), text, text).text).toBe('=== P\nz [Z]\n');
  });

  // @verifies SPEC-VSC-013
  it('UT-PAG-11 id の候補と名前の変更は、同じページの中だけを対象にする', () => {
    const text = '=== P\na [A]\n=== Q\nb [B]\na [A]\n\n';
    expect(completeId(text, 5, 0)?.nodes.map((n) => n.id)).toEqual(['b', 'a']);
    expect(completeId(text, 2, 5)).toBeUndefined();
    expect(mentions(text).map((m) => [m.id, m.line, m.page])).toEqual([
      ['a', 1, 1],
      ['b', 3, 2],
      ['a', 4, 2],
    ]);
  });

  // @verifies SPEC-PUL-010
  it('UT-PAG-12 書きかけのテキストには取り込むだけで、図のページを変えない', () => {
    const only = TEXT.slice(0, TEXT.indexOf('\n=== A &'));
    const draft = pullBook(SOURCE.replace('value="A"', 'value="Ay"'), only, TEXT, true);
    expect(draft.text).toBe(only.replace('[A]', '[Ay]'));
    // 保存したときに、消したページを図から消す
    expect(sync(draft.xml, draft.text, draft.base).xml).not.toContain('Other');
  });

  describe('並び順', () => {
    const P = (n: string) => page(n, `id-${n}`, box('a', `In ${n}`));
    const T = (n: string) => `=== ${n}\na [In ${n}]\n`;
    const figureOf = (order: string) => book(...[...order].map(P));
    const textOf = (order: string) => [...order].map(T).join('\n');

    // @verifies SPEC-PAT-030 SPEC-PUL-011
    it('UT-PAG-13 テキストでも図でも、並べ替えるともう一方も同じ順になり、中身は変わらない', () => {
      for (const order of ['BAC', 'CAB', 'CBA', 'ACB']) {
        const after = { text: textOf(order), xml: figureOf(order), warnings: [] };
        expect(sync(figureOf('ABC'), textOf(order), textOf('ABC')), order).toEqual(after);
        expect(sync(figureOf(order), textOf('ABC'), textOf('ABC')), order).toEqual(after);
        // 両方で同じように並べ替えた
        expect(sync(figureOf(order), textOf(order), textOf('ABC')), order).toEqual(after);
      }
    });

    // @verifies SPEC-PUL-011
    it('UT-PAG-14 両方で違う順に並べ替えたら、テキスト側を使って知らせる', () => {
      const out = sync(figureOf('CAB'), textOf('BAC'), textOf('ABC'));
      expect(out).toMatchObject({ text: textOf('BAC'), xml: figureOf('BAC') });
      expect(out.warnings).toHaveLength(1);
    });

    // @verifies SPEC-PUL-011
    it('UT-PAG-15 図で並べ替えても、コメントは同じページに付いたまま動く', () => {
      const text = '# 全体のメモ\n\n=== A\n# A の中\na [In A]\n\n# B の説明\n=== B\na [In B]';
      expect(sync(figureOf('BA'), text, text).text).toBe(
        '# 全体のメモ\n\n# B の説明\n=== B\na [In B]\n\n=== A\n# A の中\na [In A]\n',
      );
    });

    // @verifies SPEC-PAT-030 SPEC-PUL-011
    it('UT-PAG-16 追加・削除・名前の変更と同時に並べ替えても、順がそろう', () => {
      // テキストで B を先頭にし、C を消し、X を間に足す
      const mine = sync(figureOf('ABC'), textOf('BXA'), textOf('ABC'));
      expect(mine).toMatchObject({ text: textOf('BXA'), warnings: [] });
      expect(extractBook(mine.xml).text).toBe(textOf('BXA'));
      expect(mine.xml).toContain(P('A'));
      const theirs = sync(figureOf('CXA'), textOf('ABC'), textOf('ABC'));
      expect(theirs).toMatchObject({ text: textOf('CXA'), xml: figureOf('CXA'), warnings: [] });
      const renamed = textOf('BA').replace('=== B', '=== 新');
      const out = sync(figureOf('AB'), renamed, textOf('AB'));
      expect(extractBook(out.xml).text).toBe(renamed);
    });

    // @verifies SPEC-PAT-030
    it('UT-PAG-17 並べ替えていなければ順を変えず、テキストにないページは元の場所に残す', () => {
      const edited = sync(figureOf('ABC'), textOf('ABC').replace('In B', 'Bee'), textOf('ABC'));
      expect(edited.xml).toBe(figureOf('ABC').replace('In B', 'Bee'));
      // 消せないページ（テキストで表せない線がある）は、2 番目のまま
      // レイヤーを指す線は、テキストに出ない
      const loose = P('B').replace('</root>', `${line('e', 'a', '1')}</root>`);
      const kept = sync(book(P('A'), loose, P('C')), textOf('CA'), textOf('ABC'));
      expect(kept.xml).toBe(book(P('C'), loose, P('A')));
      // 前回の内容が分からなければ、図の順に合わせる
      expect(sync(figureOf('BA'), textOf('AB'))).toMatchObject({
        text: textOf('BA'),
        xml: figureOf('BA'),
      });
      // 同じ名前でも、中身で見分ける
      const same = (order: string) => textOf(order).replace(/=== ./g, '=== P');
      const twin = (order: string) => figureOf(order).replace(/name="."/g, 'name="P"');
      expect(sync(twin('AB'), same('BA'), same('AB')).xml).toBe(twin('BA'));
    });
  });
});
