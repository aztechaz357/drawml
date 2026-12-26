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
import { box, line, SWIMLANE, wrap } from '../fixtures';

const TOPIC = 'whiteSpace=wrap;html=1;rounded=1;arcSize=50;treeFolding=1;treeMoving=1;';
const hide = (xml: string) => xml.replace('<mxCell ', '<mxCell visible="0" ');
const fold = (xml: string) => xml.replace('<mxCell ', '<mxCell collapsed="1" ');
const topic = (id: string, x: number, y: number) =>
  box(id, id.toUpperCase(), [x, y, 80, 30], TOPIC);
/** root → a → b、root → c のマインドマップ。 */
const OPEN = wrap(
  [
    topic('root', 0, 100),
    topic('a', 200, 0),
    topic('b', 400, 0),
    topic('c', 200, 200),
    line('ra', 'root', 'a'),
    line('ab', 'a', 'b'),
    line('rc', 'root', 'c'),
  ].join('\n'),
);
const TEXT = `root [ROOT]  @rounded
a    [A]  @rounded
b    [B]  @rounded
c    [C]  @rounded

root -> a
a -> b
root -> c
`;
const FOLDED = TEXT.replace('[ROOT]  @rounded', '[ROOT]  @rounded @collapsed');

const save = (xml: string, text: string, base?: string) => {
  const { diagram, errors } = parse(text);
  expect(errors).toEqual([]);
  return patch(xml, diagram, base === undefined ? undefined : parse(base).diagram).xml;
};
const cellsOf = (xml: string) => DrawioFile.parse(xml).cells;
const hiddenIn = (xml: string) =>
  [...cellsOf(xml).values()]
    .filter((c) => !c.isVisible)
    .map((c) => c.id)
    .sort();
const errorsOf = (text: string) =>
  parse(text).errors.map((e) => [text.split('\n')[e.line - 1]?.slice(e.start, e.end), e.fix]);

describe('折りたたみ', () => {
  // @verifies SPEC-DSL-023
  it('UT-FLD-01 形の後ろに印を書け、ほかの言葉は近い書き方を示す', () => {
    const text = `a [A]  @collapsed
b [B]  @rounded @collapsed

group g [G] @collapsed {
  d [D]
}

group p [P] @package @collapsed {
  e [E]
}
c [C]  @class @collapsed {
  + x
}
`;
    const { diagram, errors } = parse(text);
    expect(errors).toEqual([]);
    expect(diagram.nodes.filter((n) => n.collapsed).map((n) => [n.id, n.shape])).toEqual([
      ['a', undefined],
      ['b', 'rounded'],
      ['g', undefined],
      ['p', 'package'],
      ['c', 'class'],
    ]);
    expect(parse(format(diagram)).diagram).toEqual(diagram);
    expect(errorsOf('a [A] @colapsed')).toEqual([['@colapsed', '@collapsed']]);
    expect(errorsOf('a [A] @rounded @fold')).toEqual([['@fold', '@collapsed']]);
    expect(errorsOf('a [A] @rounded @cloud')).toEqual([['@cloud', undefined]]);
    expect(errorsOf('group a [A] @collapse {\n}')).toEqual([['@collapse', '@collapsed']]);
    expect(alignText('a [A]   @rounded   @collapsed\nbbb [B] @cloud')).toBe(
      'a   [A]  @rounded @collapsed\nbbb [B]  @cloud',
    );
  });

  // @verifies SPEC-EXT-021
  it('UT-FLD-02 折りたたんだ図形に印を付け、隠れた図形もそのまま出す', () => {
    const cells = [topic('root', 0, 100), topic('a', 200, 0), line('ra', 'root', 'a')];
    const xml = wrap([fold(cells[0] as string), ...cells.slice(1).map(hide)].join('\n'));
    const found = extract(xml);
    expect(found).toEqual({
      text: 'root [ROOT]  @rounded @collapsed\na    [A]  @rounded\n\nroot -> a\n',
      xml,
      hidden: 0,
    });
    expect(compareBook(xml, found.text)).toEqual([]);
    const without = found.text.replace(' @collapsed', '');
    expect(compareBook(xml, without).map((d) => d.line)).toEqual([1]);
    expect(save(xml, found.text, found.text)).toBe(xml);
  });

  // @verifies SPEC-PUL-020
  it('UT-FLD-03 図で折りたたむか開くと、書いた体裁を残して印だけを付け外しする', () => {
    const folded = save(OPEN, FOLDED, TEXT);
    const mine = TEXT.replace('root [ROOT]', '# メモ\nroot   [ROOT]');
    const pulled = pull(folded, mine, mine);
    expect(pulled.text).toBe(mine.replace('[ROOT]  @rounded', '[ROOT]  @rounded @collapsed'));
    expect(pulled.conflicts).toEqual([]);
    expect(pull(OPEN, pulled.text, pulled.text).text).toBe(mine);
    // 前の版のテキストにも、次に保存したときに付く
    expect(pull(folded, TEXT).text).toBe(FOLDED);

    const group = wrap(
      [fold(box('g', 'G', [0, 0, 200, 30], SWIMLANE)), box('x', 'X', [20, 40], '', 'g')].join('\n'),
    );
    const text = 'group g [G]  {\n  x [X]\n}\n';
    const once = pull(group, text, text).text;
    expect(once).toBe('group g [G] @collapsed {\n  x [X]\n}\n');
    expect(pull(group.replace(' collapsed="1"', ''), once, once).text).toBe(
      'group g [G] {\n  x [X]\n}\n',
    );
    // 形も一緒に変わったとき
    const plain = 'root [ROOT] @collapsed\n';
    const shaped = wrap(fold(topic('root', 0, 0)));
    expect(pull(shaped, plain, plain).text).toBe('root [ROOT] @rounded @collapsed\n');
    const square = shaped.replace('rounded=1', 'rounded=0');
    const rounded = 'root [ROOT] @rounded @collapsed\n';
    expect(parse(pull(square, rounded, rounded).text).diagram.nodes).toEqual(extractNodes(square));
  });

  // @verifies SPEC-PAT-048
  it('UT-FLD-04 印を足すと矢印の先を隠し、消すと元に戻る', () => {
    const folded = save(OPEN, FOLDED, TEXT);
    expect(cellsOf(folded).get('root')?.isCollapsed).toBe(true);
    expect(hiddenIn(folded)).toEqual(['a', 'ab', 'b', 'c', 'ra', 'rc']);
    expect(save(folded, TEXT, FOLDED)).toBe(OPEN);

    // 内側だけ畳んであれば、外側を開いても隠れたまま
    const both = FOLDED.replace('[A]  @rounded', '[A]  @rounded @collapsed');
    const nested = save(folded, both, FOLDED);
    expect(hiddenIn(nested)).toEqual(hiddenIn(folded));
    const inner = TEXT.replace('[A]  @rounded', '[A]  @rounded @collapsed');
    expect(hiddenIn(save(nested, inner, both))).toEqual(['ab', 'b']);

    // Draw.io で開けるように、折りたたみの指定のない図形には足す
    const plain = wrap([box('a', 'A'), box('b', 'B', [200, 0]), line('e', 'a', 'b')].join('\n'));
    const marked = save(plain, 'a [A] @collapsed\nb [B]\na -> b', 'a [A]\nb [B]\na -> b');
    expect(cellsOf(marked).get('a')?.style).toContain('treeFolding=1');
    expect(hiddenIn(marked)).toEqual(['b', 'e']);
  });

  // @verifies SPEC-PAT-048
  it('UT-FLD-05 畳んだ先に足したものは隠し、つながりがなくなったものは見えるようにする', () => {
    const folded = save(OPEN, FOLDED, TEXT);
    const added = save(folded, `${FOLDED}b -> d\n`.replace('\n\n', '\nd [D]\n\n'), FOLDED);
    expect(cellsOf(added).get('d')?.isVisible).toBe(false);
    expect(hiddenIn(added)).toHaveLength(hiddenIn(folded).length + 2);
    const cut = save(folded, FOLDED.replace('root -> a\n', ''), FOLDED);
    expect(hiddenIn(cut)).toEqual(['c', 'rc']);
    const gone = save(
      folded,
      FOLDED.replace(/^root .*\n/, '').replace(/^root ->.*\n/gm, ''),
      FOLDED,
    );
    expect(hiddenIn(gone)).toEqual([]);
    // 見えている図形へ矢印を足しても、図形は隠さない
    const other = wrap(
      [
        fold(topic('root', 0, 0)),
        hide(topic('a', 200, 0)),
        hide(line('ra', 'root', 'a')),
        topic('z', 200, 200),
      ].join('\n'),
    );
    const { text } = extract(other);
    expect(hiddenIn(save(other, `${text}root -> z\n`, text))).toEqual(['a', 'ra']);
  });

  // @verifies SPEC-PAT-048
  it('UT-FLD-06 グループは枠を縮めて畳み、開くと元の大きさに戻る', () => {
    const open = wrap(
      [
        box('g', 'G', [10, 20, 300, 200], SWIMLANE),
        box('x', 'X', [20, 40], undefined, 'g'),
        box('y', 'Y', [500, 20]),
      ].join('\n'),
    );
    const text = 'group g [G] {\n  x [X]\n}\ny [Y]\n';
    const marked = text.replace('{', '@collapsed {');
    const folded = save(open, marked, text);
    const g = cellsOf(folded).get('g');
    expect(g?.rect).toEqual({ x: 10, y: 20, width: 300, height: 30 });
    expect(g?.alternateBounds).toEqual({ x: 10, y: 20, width: 300, height: 200 });
    const back = cellsOf(save(folded, text, marked)).get('g');
    expect([back?.isCollapsed, back?.rect]).toEqual([
      false,
      { x: 10, y: 20, width: 300, height: 200 },
    ]);

    // 畳んだまま中身を足すと、開いたときの枠に収まる
    const more = save(folded, marked.replace('x [X]', 'x [X]\n  z [Z]'), marked);
    const [frame, z] = ['g', 'z'].map((id) => cellsOf(more).get(id));
    expect([frame?.isCollapsed, frame?.rect.height]).toEqual([true, 30]);
    const inside = z?.rect as { x: number; y: number; width: number; height: number };
    expect(inside.y).toBeGreaterThanOrEqual(30);
    expect(inside.y + inside.height).toBeLessThanOrEqual(frame?.alternateBounds?.height ?? 0);
    expect(inside.x + inside.width).toBeLessThanOrEqual(frame?.alternateBounds?.width ?? 0);

    // パッケージは、Draw.io で開けるように印を出す
    const pack = 'group p [P] @package {\n  q [Q]\n}\n';
    const made = save('', pack.replace('{', '@collapsed {'));
    expect(cellsOf(made).get('p')?.style).toContain('collapsible=1');
    expect(extract(made).text).toBe(pack.replace('{', '@collapsed {'));
    const opened = cellsOf(save(made, pack, pack.replace('{', '@collapsed {'))).get('p');
    expect(opened?.rect.height).toBe(cellsOf(save('', pack)).get('p')?.rect.height);

    // 大きさの記録がなければ、中身が入る大きさにする
    const bare = open
      .replace('id="g"', 'id="g" collapsed="1"')
      .replace('height="200"', 'height="30"');
    expect(cellsOf(save(bare, text, marked)).get('g')?.rect.height).toBe(130);
  });

  // @verifies SPEC-PAT-048
  it('UT-FLD-07 クラスを開いても下の図形をずらさず、前回のテキストがなければ開かない', () => {
    const text = 'C [C] @class {\n  + a\n  + b\n}\nbelow [Below]\n';
    const made = save('', text);
    const marked = text.replace('@class', '@class @collapsed');
    const folded = save(made, marked, text);
    const before = cellsOf(folded).get('below')?.rect;
    const pushed = patch(folded, parse(text).diagram, parse(marked).diagram, true);
    expect(pushed.pushed).toBe(0);
    expect(cellsOf(pushed.xml).get('below')?.rect).toEqual(before);
    expect(cellsOf(pushed.xml).get('C')?.rect).toEqual(cellsOf(made).get('C')?.rect);
    expect(save(folded, text)).toBe(folded);
  });

  // @verifies SPEC-DSL-023
  it('UT-FLD-08 色分けでも、形と折りたたみの印を区別する', () => {
    const { patterns } = JSON.parse(readFileSync('syntaxes/drawml.tmLanguage.json', 'utf8'));
    const marksIn = (text: string) =>
      patterns.flatMap((p: Record<string, unknown>) => {
        const source = (p.begin ?? p.match) as string;
        const names = (p.beginCaptures ?? p.captures ?? {}) as Record<string, { name: string }>;
        const found = new RegExp(source, 'u').exec(text);
        return found
          ? [...found].flatMap((part, i) => (part?.startsWith('@') && i > 0 ? names[i]?.name : []))
          : [];
      });
    const [shape, mark] = ['support.type.drawml', 'keyword.other.drawml'];
    expect(marksIn('a [A] @collapsed')).toEqual([mark]);
    expect(marksIn('a [A] @rounded @collapsed')).toEqual([shape, mark]);
    expect(marksIn('group a [A] @package @collapsed {')).toEqual([shape, mark]);
    expect(marksIn('a [A] @class @collapsed {').slice(0, 2)).toEqual([shape, mark]);
  });

  // @verifies SPEC-DSL-023 SPEC-PAT-047 SPEC-PAT-048
  it('UT-FLD-09 @like と一緒に書いても、印と畳んだ状態が残る', () => {
    const star = box('s', 'S', [600, 0, 50, 50], 'shape=mxgraph.basic.star;html=1;');
    const figure = OPEN.replace('</root>', `${star}</root>`);
    const base = `${TEXT}s [S]\n`;
    const text = base.replace('[ROOT]  @rounded', '[ROOT] @like(s) @collapsed');
    const settled = base.replace('[ROOT]  @rounded', '[ROOT] @collapsed');
    expect(format(parse(text).diagram)).toContain('[ROOT]  @like(s) @collapsed');
    // 開いている図形を畳むときも、前から畳んでいる図形の見た目を変えるときも同じ
    const already = save(figure, base.replace('@rounded', '@rounded @collapsed'), base);
    const starts: [string, string][] = [
      [figure, base],
      [already, base.replace('@rounded', '@rounded @collapsed')],
    ];
    for (const [source, before] of starts) {
      const xml = save(source, text, before);
      expect(hiddenIn(xml)).toEqual(['a', 'ab', 'b', 'c', 'ra', 'rc']);
      expect(cellsOf(xml).get('root')?.style).toMatch(/basic\.star.*treeFolding=1/);
      expect(settleBook(xml, text)).toBe(settled);
      expect(compareBook(xml, settled)).toEqual([]);
      expect(save(xml, text, settled)).toBe(xml);
      expect(hiddenIn(save(xml, settled.replace(' @collapsed', ''), settled))).toEqual([]);
    }
  });
});

const extractNodes = (xml: string) => parse(extract(xml).text).diagram.nodes;
