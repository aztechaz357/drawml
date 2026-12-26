import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { alignText } from '../../src/core/align';
import { compareBook } from '../../src/core/compare';
import { DrawioFile } from '../../src/core/drawio';
import { extract } from '../../src/core/extract';
import { format } from '../../src/core/formatter';
import { settleBook } from '../../src/core/pages';
import { parse } from '../../src/core/parser';
import { patch } from '../../src/core/patch';
import { pull } from '../../src/core/pull';
import { box, SWIMLANE, wrap } from '../fixtures';

const PLAIN = 'rounded=0;whiteSpace=wrap;html=1;';
const RED = `${PLAIN}fillColor=#f8cecc;strokeColor=#b85450;`;
const one = (style: string) => wrap(box('a', 'A', [10, 20], style));
const styleOf = (xml: string, id = 'a') => DrawioFile.parse(xml).cells.get(id)?.style ?? '';
const save = (source: string, text: string, base?: string) =>
  patch(source, parse(text).diagram, base === undefined ? undefined : parse(base).diagram);
/** 前のテキストから next に書き換えて保存したときの、a のスタイル。 */
const repaint = (style: string, next: string) => {
  const source = one(style);
  const { text } = extract(source);
  return styleOf(save(source, next, text).xml);
};

describe('図形の塗りの色', () => {
  // @verifies SPEC-DSL-025
  it('UT-CLR-01 名前か値で書け、同じ色は同じものとして読む', () => {
    const fillOf = (mark: string) => parse(`a [A] ${mark}`).diagram.nodes[0]?.fill;
    expect(fillOf('@fill(red)')).toBe('red');
    expect(fillOf('@cylinder @fill( #0F62FE ) @collapsed')).toBe('#0f62fe');
    expect(fillOf('@fill(#abc)')).toBe('#aabbcc');
    expect(fillOf('@fill(#DAE8FC)')).toBe('blue');
    // 白は、色を付けていないのと同じ
    expect(fillOf('@fill(#fff)')).toBeUndefined();
    const text =
      'group g [G] @package @fill(gray) @collapsed {\n  a   [A]  @rounded @fill(red)\n  long [B]  @fill(#0f62fe)\n}\n';
    expect(parse(text).errors).toEqual([]);
    const { diagram } = parse(text);
    expect(parse(format(diagram)).diagram).toEqual(diagram);
    expect(parse('a [A]\nb [B] @like(a) @fill(red)').errors).toEqual([]);
  });

  // @verifies SPEC-DSL-025
  it('UT-CLR-02 使えない色と書き方には、近いものを示す', () => {
    const wrong = (line: string) => {
      const [error, ...rest] = parse(line).errors;
      expect(rest, line).toEqual([]);
      if (!error?.fix) return error?.message;
      const fixed = line.slice(0, error.start) + error.fix + line.slice(error.end);
      expect(parse(fixed).errors, fixed).toEqual([]);
      return fixed;
    };
    expect(wrong('a [A] @fill(gren)')).toBe('a [A] @fill(green)');
    expect(wrong('a [A] @cylinder @fill(Grey) @collapsed')).toBe(
      'a [A] @cylinder @fill(gray) @collapsed',
    );
    expect(wrong('a [A] @fill(turquoise)')).toContain('#0f62fe');
    expect(wrong('a [A] @fill(#12345)')).toContain('#12345');
    for (const mark of ['@fill', '@fill()', '@fill(red']) {
      expect(wrong(`a [A] ${mark}`), mark).toContain('@fill(red)');
    }
    // 色らしい書き方
    expect(wrong('a [A] @red')).toBe('a [A] @fill(red)');
    expect(wrong('a [A] @color(#0f62fe)')).toBe('a [A] @fill(#0f62fe)');
    expect(wrong('a [A] @cylinder @blue')).toBe('a [A] @cylinder @fill(blue)');
    expect(wrong('group g [G] @red {\n}')).toBe('group g [G] @fill(red) {\n}');
    // 逆の順
    expect(wrong('a [A] @fill(red) @cylinder')).toBe('a [A] @cylinder @fill(red)');
    expect(wrong('a [A] @collapsed @fill(red)')).toBe('a [A] @fill(red) @collapsed');
    // 塗りも形の一部のもの
    expect(wrong('a [A] @aws.lambda @fill(red)')).toContain('aws.lambda');
    expect(wrong('a [] @start @fill(red)')).toContain('start');
  });

  // @verifies SPEC-EXT-023
  it('UT-CLR-03 塗った図形にだけ色を出し、そのまま保存すると図は変わらない', () => {
    const styles = {
      named: RED,
      upper: `${PLAIN}fillColor=#F8CECC;`,
      value: `${PLAIN}fillColor=#0F62FE;fontColor=#ffffff;`,
      plain: PLAIN,
      white: `${PLAIN}fillColor=#FFFFFF;`,
      none: `${PLAIN}fillColor=none;`,
      css: `${PLAIN}fillColor=red;`,
      dark: `${PLAIN}fillColor=light-dark(#f8cecc,#331111);`,
      icon: 'shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.lambda;fillColor=#ED7100;',
      dot: 'ellipse;shape=startState;fillColor=#ff0000;',
      frame: `${SWIMLANE}fillColor=#d5e8d4;`,
    };
    const source = wrap(
      Object.entries(styles)
        .map(([id, style], i) => box(id, id, [0, i * 100], style))
        .join('\n'),
    );
    const { text, xml } = extract(source);
    const fills = Object.fromEntries(parse(text).diagram.nodes.map((n) => [n.id, n.fill]));
    expect(fills).toEqual({
      named: 'red',
      upper: 'red',
      value: '#0f62fe',
      frame: 'green',
      ...Object.fromEntries(
        ['plain', 'white', 'none', 'css', 'dark', 'icon', 'dot'].map((id) => [id, undefined]),
      ),
    });
    expect(xml).toBe(source);
    expect(save(source, text, text)).toMatchObject({ xml: source, changed: false });
    expect(save(source, text)).toMatchObject({ xml: source, changed: false });
  });

  // @verifies SPEC-PAT-050
  it('UT-CLR-04 塗りと、組になる枠線だけを変え、消すと元の色に戻す', () => {
    expect(repaint(PLAIN, 'a [A] @fill(red)')).toBe(RED);
    expect(repaint(RED, 'a [A] @fill(blue)')).toBe(
      `${PLAIN}fillColor=#dae8fc;strokeColor=#6c8ebf;`,
    );
    expect(repaint(RED, 'a [A] @fill(#0f62fe)')).toBe(`${PLAIN}fillColor=#0f62fe;`);
    expect(repaint(RED, 'a [A]')).toBe(PLAIN);
    // 人が選んだ枠線と、ほかの見た目は残す
    const own = `${PLAIN}fillColor=#f8cecc;strokeColor=#000099;dashed=1;fontColor=#333333;`;
    expect(repaint(own, 'a [A] @fill(blue)')).toBe(
      `${PLAIN}strokeColor=#000099;dashed=1;fontColor=#333333;fillColor=#dae8fc;`,
    );
    expect(repaint(own, 'a [A]')).toBe(`${PLAIN}strokeColor=#000099;dashed=1;fontColor=#333333;`);
    // 前の塗りに合わせたグラデーションは残さない
    expect(repaint(`${RED}gradientColor=#ea6b66;`, 'a [A] @fill(blue)')).not.toContain('gradient');
    // 文字だけの図形には、枠線を付けない
    const text = 'text;html=1;strokeColor=none;fillColor=none;';
    expect(repaint(text, 'a [A] @text @fill(red)')).toBe(
      'text;html=1;strokeColor=none;fillColor=#f8cecc;',
    );
    expect(repaint(`${text}fillColor=#f8cecc;`, 'a [A] @text')).toBe(text);
    // 位置・大きさ・ラベルは変わらない
    const source = one(PLAIN);
    const { xml } = save(source, 'a [A] @fill(red)', 'a [A]');
    expect(xml).toBe(source.replace(PLAIN, RED));
  });

  // @verifies SPEC-PAT-050
  it('UT-CLR-05 新しい図形・グループ・クラスも塗れ、形を変えても色が残る', () => {
    const text = `group g [G] @fill(gray) {
  a [A]  @cylinder @fill(red)
}

c [C]  @class @fill(blue) {
  + x
}
t [T]  @table @fill(#0f62fe)
b [B]
`;
    const { xml } = save('', text);
    expect(extract(xml).text).toBe(text);
    // 形も色も一緒に変える
    const next = text
      .replace('@cylinder', '@text')
      .replace('@class', '@block')
      .replace(' {\n  + x\n}', '')
      .replace('b [B]', 'b [B]  @hexagon @fill(green)');
    const changed = save(xml, next, text);
    expect(changed.warnings).toEqual([]);
    expect(parse(extract(changed.xml).text).diagram.nodes).toEqual(parse(next).diagram.nodes);
    // 開始点にすると、塗りは形のものに戻る
    expect(repaint(RED, 'a [A] @start')).toContain('fillColor=strokeColor;');
    // 前回のテキストが分からなければ、書いていない色は消さず、書いた色は付ける
    expect(save(one(RED), 'a [A]').changed).toBe(false);
    expect(styleOf(save(one(RED), 'a [A] @fill(blue)').xml)).toContain('#dae8fc');
  });

  // @verifies SPEC-PAT-046 SPEC-PAT-047 SPEC-PAT-050
  it('UT-CLR-06 見本から写した色もテキストに書き、色を書けばそちらを使う', () => {
    const source = one(RED);
    const base = extract(source).text;
    const text = `${base}b [B]  @like(a)\nc [C]  @like(a) @fill(blue) @collapsed\nd [D]  @like(a) @collapsed\n`;
    const { xml } = save(source, text, base);
    const settled = settleBook(xml, text);
    expect(settled).toBe(
      `${base}b [B]  @fill(red)\nc [C] @fill(blue) @collapsed\nd [D]  @fill(red) @collapsed\n`,
    );
    expect(compareBook(xml, settled)).toEqual([]);
  });

  // @verifies SPEC-PUL-022
  it('UT-CLR-07 図で塗ると、書いた体裁を残して色だけを足し、書き換え、消す', () => {
    const paint = (to: string, text: string) => pull(one(to), text, text);
    const BLUE = `${PLAIN}fillColor=#dae8fc;`;
    // 前の版のテキストには、図を変えずに色を足す
    const added = paint(RED, '# 図\na  [A]\n');
    expect(added).toMatchObject({ text: '# 図\na  [A]  @fill(red)\n', xml: one(RED) });
    expect(paint(`${RED}rounded=1;`, 'a [A]   @rounded\n').text).toBe(
      'a [A]   @rounded @fill(red)\n',
    );
    expect(paint(BLUE, 'a [A]  @fill( red )\n').text).toBe('a [A]  @fill(blue)\n');
    expect(paint(PLAIN, 'a [A]  @fill(red)\n').text).toBe('a [A]\n');
    // 折りたたみの印や { があっても、間に入れる
    const folded = one(RED).replace('<mxCell id="a"', '<mxCell collapsed="1" id="a"');
    expect(pull(folded, 'a [A]  @collapsed\n', 'a [A]  @collapsed\n').text).toBe(
      'a [A]  @fill(red) @collapsed\n',
    );
    expect(
      pull(one(PLAIN), 'a [A]  @fill(red) @collapsed\n', 'a [A]  @fill(red) @collapsed\n').text,
    ).toBe('a [A]\n');
    const frame = (style: string) => wrap(box('g', 'G', [0, 0, 200, 100], SWIMLANE + style));
    expect(pull(frame('fillColor=#dae8fc;'), 'group g [G] {\n}\n', 'group g [G] {\n}\n').text).toBe(
      'group g [G] @fill(blue) {\n}\n',
    );
    // 色を付けたままアイコンに変えると、色の印は消える
    const icon = one(
      'shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.lambda;fillColor=#ED7100;',
    );
    const kept = pull(icon, 'a [A]  @cylinder @fill(red)\n', 'a [A]  @cylinder @fill(red)\n').text;
    expect(kept).toBe('a [A]  @aws.lambda\n');
  });

  // @verifies SPEC-PUL-022
  it('UT-CLR-08 テキストと図で別の色にしたら、テキストを使って知らせる', () => {
    const r = pull(one(RED), 'a [A]  @fill(blue)\n', 'a [A]\n');
    expect(r.text).toBe('a [A]  @fill(blue)\n');
    expect(r.conflicts).toHaveLength(1);
    // 同じ色にしていれば、何も知らせない
    expect(pull(one(RED), 'a [A]  @fill(red)\n', 'a [A]\n').conflicts).toEqual([]);
    // テキストでアイコンに変えた図形には、書けない色を足さない
    const other = pull(one(RED), 'a [A]  @aws.lambda\n', 'a [A]\n');
    expect(parse(other.text).errors).toEqual([]);
  });

  // @verifies SPEC-CLI-008 SPEC-DSL-020
  it('UT-CLR-09 色の違いを知らせ、整形しても印を残す', () => {
    expect(compareBook(one(RED), 'a [A]  @fill(red)\n')).toEqual([]);
    const [difference] = compareBook(one(RED), 'a [A]\n');
    expect(difference?.line).toBe(1);
    expect(difference?.message).toContain('@fill(red)');
    expect(alignText('a [A] @cylinder   @fill(red)  @collapsed\nlong [B] @fill(blue)\n')).toBe(
      'a    [A]  @cylinder @fill(red) @collapsed\nlong [B]  @fill(blue)\n',
    );
    expect(alignText('group  g [G]  @package @fill(red)   @collapsed {\n}\n')).toBe(
      'group g [G] @package @fill(red) @collapsed {\n}\n',
    );
  });

  // @verifies SPEC-VSC-001
  it('UT-CLR-10 色分けで、形と色と折りたたみの印を見分ける', () => {
    const { patterns } = JSON.parse(readFileSync('syntaxes/drawml.tmLanguage.json', 'utf8'));
    type Pattern = { match?: string; begin?: string; captures?: object; beginCaptures?: object };
    const read = (line: string) => {
      for (const p of patterns as Pattern[]) {
        const found = new RegExp((p.match ?? p.begin) as string, 'u').exec(line);
        const names = Object.entries(p.captures ?? p.beginCaptures ?? {});
        if (found) {
          return Object.fromEntries(
            names.flatMap(([n, { name }]) => (found[Number(n)] ? [[name, found[Number(n)]]] : [])),
          );
        }
      }
      return {};
    };
    for (const line of [
      'a [A]  @cylinder @fill(red) @collapsed',
      'group g [G] @package @fill(red) @collapsed {',
      'c [C] @class @fill(red) @collapsed {',
      't [T] @table @fill(red) @collapsed {',
    ]) {
      expect(read(line), line).toMatchObject({
        'support.type.drawml': line.split(/\s+/).find((w) => /^@[cpt]\w+$/.test(w)),
        'constant.other.color.drawml': '@fill(red)',
        'keyword.other.drawml': '@collapsed',
      });
    }
    const alone = read('a [A] @fill(#0f62fe)');
    expect(alone).not.toHaveProperty(['support.type.drawml']);
    expect(alone).toMatchObject({ 'constant.other.color.drawml': '@fill(#0f62fe)' });
  });
});
