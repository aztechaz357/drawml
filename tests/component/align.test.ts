import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { alignText } from '../../src/core/align';
import { extract } from '../../src/core/extract';
import { format } from '../../src/core/formatter';
import type { Diagram } from '../../src/core/model';
import { checkBook, readBook } from '../../src/core/pages';
import { parse } from '../../src/core/parser';
import { patch } from '../../src/core/patch';
import { mutate, random } from '../random';

const text = (...lines: string[]) => `${lines.join('\n')}\n`;
const changed = (from: string, to: string) => {
  const [a, b] = [from.split('\n'), to.split('\n')];
  expect(b).toHaveLength(a.length);
  return a.flatMap((line, i) => (line === b[i] ? [] : [i]));
};

describe('テキストの整形', () => {
  // @verifies SPEC-DSL-020
  it('UT-FMT-01 字下げとラベルの桁がそろい、コメント・空行・行の順は変わらない', () => {
    const messy = text(
      '  # 全体',
      'web[Web]@rounded',
      '    database   [保存]  ',
      '   ',
      '',
      'group g[G]{',
      '# 中',
      'api [API]@class{',
      '+ get():  void',
      '    --',
      '}',
      ' group inner   @package  {',
      ' 認証 [認証]',
      'web',
      '}',
      '      }',
      'R [R]@requirement{',
      'id:1',
      'text  :  本文',
      '}',
      'web->api:  取得',
      'api "1"-->"多"   web',
    );
    expect(alignText(messy)).toBe(
      text(
        '# 全体',
        'web      [Web]  @rounded',
        'database [保存]',
        '',
        '',
        'group g [G] {',
        '  # 中',
        '  api [API]  @class {',
        '    + get():  void',
        '    --',
        '  }',
        '  group inner @package {',
        '    認証 [認証]',
        '    web',
        '  }',
        '}',
        'R [R]  @requirement {',
        '  id: 1',
        '  text: 本文',
        '}',
        'web -> api : 取得',
        'api "1" --> "多" web',
      ),
    );
  });

  // @verifies SPEC-DSL-020
  it('UT-FMT-02 形と矢印の桁は、そろえて書いてあるところだけをそろえる', () => {
    const aligned = text(
      'a   [Alpha]  @rect',
      'bcd [B]      @cylinder',
      '',
      'a   -> bcd : x',
      'bcd -> a   : y',
    );
    expect(alignText(aligned)).toBe(aligned);
    const more = aligned
      .replace('\n\n', '\nlonger [Longer label] @rect\n\n')
      .concat('longer -> a : z\n');
    expect(alignText(more)).toBe(
      text(
        'a      [Alpha]         @rect',
        'bcd    [B]             @cylinder',
        'longer [Longer label]  @rect',
        '',
        'a      -> bcd : x',
        'bcd    -> a   : y',
        'longer -> a   : z',
      ),
    );
    const plain = text(
      'a   [Alpha]  @rect',
      'bcd [B]  @cylinder',
      '',
      'a -> bcd : x',
      'bcd -> a : y',
    );
    expect(alignText(plain)).toBe(plain);
    // 1 行だけの余分な空白は、そろえたとはみなさない
    expect(alignText(plain.replace('a -> bcd', 'a  ->   bcd'))).toBe(plain);
  });

  // @verifies SPEC-DSL-020
  it('UT-FMT-03 1 行足しても、変わるのは同じまとまりの行だけ', () => {
    const before = text('a [A]', 'b [B]', '', 'c [C]', 'd [D]', '', 'a -> b', 'c -> d');
    const typed = before.replace('d [D]', 'd [D]\nlonger [L]').concat('longer -> a\n');
    expect(changed(typed, alignText(typed))).toEqual([3, 4]);
  });

  // @verifies SPEC-DSL-020
  it('UT-FMT-04 書き間違いのある行はそのまま残し、括弧が合わなければ字下げを変えない', () => {
    const wrong = [
      '  muchlonger   [X]   @zzzzzz',
      '??   ?',
      ' a->   nothing',
      ' a -satisfi->a',
      '   a[二重]',
      '  nothing',
    ];
    const made = alignText(text('a[A]', ...wrong, ' b   [B]'));
    expect(made).toBe(text('a [A]', ...wrong, 'b [B]'));
    expect(alignText(text('group g[G]{', ' a[A]', '   b  [B]'))).toBe(
      text('group g[G]{', ' a [A]', '   b [B]'),
    );
    expect(alignText(text('  a[A]', ' }', '   b  [B]'))).toBe(text('  a [A]', ' }', '   b [B]'));
    // 閉じていない要求やクラスの中
    const open = text('a [A] @class {', ' x', '   y');
    expect(alignText(open)).toBe(open);
  });

  // @verifies SPEC-DSL-020
  it('UT-FMT-05 ラベルと行の中の空白は変えない', () => {
    const kept = text(
      'a [  x   ->  y ]  @rect',
      't [T]  @table {',
      '  PK  id',
      '  # メモ   1',
      '}',
      '#a   b',
      'a "  1  " -> "\\"  " t : p   q : r',
    );
    expect(alignText(kept)).toBe(kept);
    expect(alignText('a -> a :\n')).toBe('a -> a :\n');
    expect(alignText('')).toBe('');
  });

  // @verifies SPEC-DSL-020 SPEC-DSL-013
  it('UT-FMT-06 ページごとに整え、改行の種類を保つ', () => {
    const messy = ['  # 前', 'x', ' ===P  q ', 'a[A]', 'group g {', '===', 'long[L]', ' b[B]'];
    const tidy = ['# 前', 'x', '=== P  q', 'a [A]', 'group g {', '===', 'long [L]', 'b    [B]'];
    for (const eol of ['\n', '\r\n']) {
      expect(alignText(messy.join(eol))).toBe(tidy.join(eol));
    }
  });

  // @verifies SPEC-DSL-020 SPEC-VSC-027
  it('UT-FMT-07 どんな空白でも、整形で中身と図は変わらず、2 回目は何も変わらない', () => {
    for (let seed = 1; seed <= 150; seed++) {
      const rnd = random(seed);
      let count = 0;
      let made: Diagram = { nodes: [], edges: [] };
      for (let i = 0; i < 6; i++) made = mutate(made, rnd, () => ++count);
      const neat = format(made);
      const base = parse(neat).diagram;
      const { xml } = patch('', base);
      const blank = () => ' '.repeat(rnd(4));
      const messy = neat
        .split('\n')
        .map((l) =>
          l
            .replace(/^\s*/, blank)
            .replace(/ (?=\[)/, blank)
            .replace(/\] +@/, () => `]${blank()}@`)
            .replace(/ (?=->|: )/, () => ` ${blank()}`)
            .replace(/(?<=->) /, () => ` ${blank()}`)
            .concat(blank()),
        )
        .join('\n');
      const once = alignText(messy);
      const where = `seed ${seed}\n${messy}`;
      expect(once.replace(/\s/g, ''), where).toBe(messy.replace(/\s/g, ''));
      changed(messy, once); // 行の数が同じ
      expect(alignText(once), where).toBe(once);
      expect(parse(once), where).toMatchObject({ errors: [], diagram: parse(messy).diagram });
      expect(patch(xml, parse(once).diagram, parse(messy).diagram).xml, where).toBe(xml);
      expect(alignText(neat), where).toBe(neat);
      expect(alignText(extract(xml).text), where).toBe(extract(xml).text);
    }
  });

  // @verifies SPEC-DSL-020 SPEC-DEV-009
  it('UT-FMT-08 図から作ったテキストと文書の例は、整形しても変わらず、例に書き間違いがない', () => {
    const made = format(parse('longer [L]\ngroup g {\n}\na [A]\nbc [B]\n').diagram);
    expect(made).toBe('longer [L]\n\ngroup g [g] {\n}\n\na  [A]\nbc [B]\n');
    expect(alignText(made)).toBe(made);
    for (const path of ['README.md', 'README.ja.md', 'docs/syntax.md', 'docs/syntax.ja.md']) {
      const examples = [...readFileSync(path, 'utf8').matchAll(/```text\r?\n([\s\S]*?)```/g)];
      expect(examples.length).toBeGreaterThan(path.startsWith('docs/') ? 5 : 0);
      for (const [, example = ''] of examples) {
        expect(alignText(example)).toBe(example);
        expect(readBook(example).length).toBeGreaterThan(0);
        expect(checkBook(example), example).toEqual([]);
      }
    }
  });
});
