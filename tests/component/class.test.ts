import { describe, expect, it } from 'vitest';
import { completeId } from '../../src/core/complete';
import { DrawioFile } from '../../src/core/drawio';
import { extract } from '../../src/core/extract';
import { format } from '../../src/core/formatter';
import { parse } from '../../src/core/parser';
import { patch } from '../../src/core/patch';
import { pull } from '../../src/core/pull';
import { mentions } from '../../src/core/rename';
import { symbols } from '../../src/core/symbols';
import { box, compress, line, wrap } from '../fixtures';

const TEXT = `Dog [Dog]  @class {
  + name: String
  # age: int
  --
  + bark(): void
}
`;
const diagram = (text: string) => {
  const result = parse(text);
  expect(result.errors, text).toEqual([]);
  return result.diagram;
};
const members = (text: string) => diagram(text).nodes[0]?.members;

// パレットの Class。新規作成の実装を使わずに組み立てる。
const FRAME =
  'swimlane;swimlaneCorners=1;fontStyle=1;align=center;verticalAlign=top;childLayout=stackLayout;horizontal=1;startSize=26;horizontalStack=0;resizeParent=1;resizeParentMax=0;resizeLast=0;collapsible=1;marginBottom=0;whiteSpace=wrap;html=1;fillColor=lightblue;';
const ROW =
  'text;strokeColor=none;fillColor=none;align=left;verticalAlign=top;spacingLeft=4;spacingRight=4;overflow=hidden;rotatable=0;whiteSpace=wrap;html=1;';
const RULE = 'line;strokeWidth=1;fillColor=none;align=left;strokeColor=inherit;';
const frame = (style = FRAME) => box('Dog', 'Dog', [40, 60, 160, 116], style);
const rows = [
  box('f1', '+ name: String', [0, 26, 160, 26], `${ROW}fontStyle=4;`, 'Dog'),
  box('f2', '# age: int', [0, 52, 160, 26], ROW, 'Dog'),
  box('rule', '', [0, 78, 160, 8], RULE, 'Dog'),
  box('m1', '+ bark(): void', [0, 86, 160, 26], ROW, 'Dog'),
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
/** 枠の中の行が、すき間なく積み重なっていることを確かめて返す。 */
const stacked = (xml: string, id = 'Dog') => {
  const file = DrawioFile.parse(xml);
  const list = file.children(id);
  const cell = file.cells.get(id);
  let y = Number(/startSize=(\d+)/.exec(cell?.style ?? '')?.[1]);
  for (const c of list) {
    expect(c.rect.y).toBe(y);
    y += c.rect.height;
  }
  expect(cell?.rect.height).toBeGreaterThanOrEqual(y);
  return list;
};

describe('UML のクラス', () => {
  // @verifies SPEC-DSL-015
  it('UT-CLS-01 属性と操作を 1 行ずつ書け、# も protected の印として読む', () => {
    expect(members(TEXT)).toEqual(['+ name: String', '# age: int', '--', '+ bark(): void']);
    expect(format(diagram(TEXT))).toBe(TEXT);
    const many = `group g [G] {\n  A [<<interface>>\\nA]  @class {\n    x [0..1]\n    a -> b\n    group z {\n    id: 1\n    改行\\nあり\n  }\n  B [B]  @class\n}\n\nA -inherit-> B\n`;
    const d = diagram(many);
    expect(d.nodes.map((n) => [n.id, n.parent, n.group])).toEqual([
      ['g', null, true],
      ['A', 'g', false],
      ['B', 'g', false],
    ]);
    expect(d.nodes[1]?.members).toEqual(['x [0..1]', 'a -> b', 'group z {', 'id: 1', '改行\nあり']);
    expect(d.nodes[2]?.members).toEqual([]);
    expect(format(d)).toBe(many);
    expect(members('A [A] @class {\n\n}\n')).toEqual([]);
    expect(members('A [A] @class {\n  a\n  ----\n}\n')).toEqual(['a', '--']);
    expect(parse('A [A] @class {\n  a\n').errors).toMatchObject([{ line: 1 }]);
  });

  // @verifies SPEC-DSL-015
  it('UT-CLS-02 行の中身を、id の候補・名前の変更・アウトラインで取り違えない', () => {
    const text = 'name [N]\nA [A] @class {\n  name\n  name [x]\n  name -> name\n}\nname -> A\n';
    expect(mentions(text).map((m) => [m.id, m.line])).toEqual([
      ['name', 0],
      ['A', 1],
      ['name', 6],
      ['A', 6],
    ]);
    expect(completeId(text, 2, 6)).toBeUndefined();
    expect(completeId(text, 6, 8)?.nodes).toHaveLength(2);
    expect(symbols(text).map((s) => [s.id, s.lastLine, s.children.length])).toEqual([
      ['name', 0, 0],
      ['A', 5, 0],
    ]);
    // 閉じ忘れても、続きを出す
    expect(symbols('A [A] @class {\n  a\ngroup g {\n  b [B]\n}\n').map((s) => s.id)).toEqual([
      'A',
      'g',
    ]);
  });

  // @verifies SPEC-EXT-014 SPEC-PAT-001
  it('UT-CLS-03 パレットのクラスをまとめて取り出し、変えなければ全ての文字を保つ', () => {
    for (const xml of [source, compress(source)]) {
      const out = extract(xml);
      expect(out).toMatchObject({ text: TEXT, xml, hidden: 0 });
      expect(patch(xml, diagram(out.text))).toMatchObject({ changed: false, xml });
    }
    // 区切りのない Class 2
    const plain = FRAME.replace('fontStyle=1', 'fontStyle=0');
    const second = wrap([frame(plain), rows[0], rows[1]].join('\n'));
    expect(extract(second).text).toBe('Dog [Dog]  @class {\n  + name: String\n  # age: int\n}\n');
  });

  // @verifies SPEC-EXT-014
  it('UT-CLS-04 部品の並びが崩れたものと、似ているだけのものは、グループのままにする', () => {
    const all = [frame(), ...rows];
    for (const cells of [
      [...all, box('x', 'Box', [0, 112], 'html=1;', 'Dog')],
      [...all, box('x', '', [0, 112], ROW, 'Dog')],
      [...all, box('x', '}', [0, 112], ROW, 'Dog')],
      [...all, box('x', '=== x', [0, 112], ROW, 'Dog')],
      [...all, box('x', '---', [0, 112], ROW, 'Dog')],
      [...all, box('o', 'Other', [400, 0]), line('e', 'f1', 'o')],
      // 一覧（List）と、状態
      [frame(FRAME.replace('startSize=26', 'startSize=30')), rows[0], rows[1]],
      [frame('swimlane;html=1;startSize=26;'), rows[0]],
    ]) {
      expect(extract(wrap(cells.join('\n'))).text).toContain('group Dog');
    }
    const connected = wrap([...all, box('o', 'Other', [400, 0]), line('e', 'Dog', 'o')].join('\n'));
    expect(extract(connected).text).toContain('@class');
  });

  // @verifies SPEC-PAT-032
  it('UT-CLS-05 新しく書くと、パレットと同じ部品を積み重ねて作る', () => {
    const long = `+ ${'長い名前'.repeat(20)}`;
    for (const text of [
      TEXT,
      'Dog [Dog]  @class\n',
      'Dog [<<interface>>\\nDog]  @class {\n  + a\n}\n',
      `Dog [Dog]  @class {\n  ${long}\n  --\n}\n`,
    ]) {
      const { xml, warnings } = patch('', diagram(text));
      expect(warnings).toEqual([]);
      expect(extract(xml).text).toBe(text);
      stacked(xml);
    }
    const file = DrawioFile.parse(patch('', diagram(TEXT)).xml);
    expect(file.cells.get('Dog')?.style).toContain('swimlane;fontStyle=1;');
    expect(file.children('Dog').map((c) => [c.label, c.rect.y, c.rect.height])).toEqual([
      ['+ name: String', 26, 26],
      ['# age: int', 52, 26],
      ['', 78, 8],
      ['+ bark(): void', 86, 26],
    ]);
    expect(DrawioFile.parse(patch(source, diagram(''), diagram(TEXT)).xml).cells.size).toBe(2);
  });

  // @verifies SPEC-PAT-032
  it('UT-CLS-06 書き換えた行だけが変わり、足す・消す・並べ替えると、見た目を残して積み直す', () => {
    expect(save(TEXT.replace('int', 'long')).xml).toBe(source.replace('int', 'long'));
    expect(save(TEXT.replace('[Dog]', '[Cat]')).xml).toBe(
      source.replace('value="Dog"', 'value="Cat"'),
    );

    const labels = (xml: string) => stacked(xml).map((c) => c.label);
    const added = save(
      TEXT.replace('  --', '  - id: int\n  --').replace('void\n', 'void\n  + run()\n'),
    );
    expect(labels(added.xml)).toEqual([
      '+ name: String',
      '# age: int',
      '- id: int',
      '',
      '+ bark(): void',
      '+ run()',
    ]);
    expect(DrawioFile.parse(added.xml).cells.get('Dog')?.rect).toMatchObject({
      x: 40,
      y: 60,
      height: 168,
    });

    const removed = save(TEXT.replace('  # age: int\n', ''));
    expect(labels(removed.xml)).toEqual(['+ name: String', '', '+ bark(): void']);
    expect(removed.xml).not.toContain('"f2"');

    const sorted = TEXT.replace(
      '  + name: String\n  # age: int\n',
      '  # age: int\n  + name: String\n',
    );
    const moved = save(sorted);
    expect(stacked(moved.xml).map((c) => c.id)).toEqual(['f2', 'f1', 'rule', 'm1']);
    expect(DrawioFile.parse(moved.xml).cells.get('f1')?.style).toContain('fontStyle=4');
    expect(extract(moved.xml).text).toBe(sorted);
    // 消して別の場所に足した行は、消した行の下線を引き継がない
    const other = save(
      TEXT.replace('  + name: String\n', '').replace('void\n', 'void\n  + new()\n'),
    );
    expect(other.xml).not.toContain('fontStyle=4');

    // 中身をなくして、また足す
    const empty = save('Dog [Dog]  @class\n');
    expect(extract(empty.xml).text).toBe('Dog [Dog]  @class\n');
    expect(labels(save(TEXT, empty.xml, 'Dog [Dog]  @class\n').xml)).toHaveLength(4);
    // 名前の行数が変わる
    const named = save(TEXT.replace('[Dog]', '[<<abstract>>\\nDog]'));
    expect(stacked(named.xml)[0]?.rect.y).toBe(42);
    for (const r of [added, removed, moved, empty, named]) expect(r.warnings).toEqual([]);
  });

  // @verifies SPEC-PUL-013
  it('UT-CLS-07 図での足す・消す・並べ替え・書き換えを、書いた体裁を残して取り込む', () => {
    const text = TEXT.replace('+ name: String', '  + name:  String')
      .replace('  --', '\n  ---')
      .replaceAll('\n', '\r\n');
    const from = source.replace('+ name: String', '+ name:  String');
    const base = extract(from).text;
    const pullOf = (cells: string[]) => pull(wrap([frame(), ...cells].join('\n')), text, base).text;
    const [f1, f2, rule, m1] = rows as [string, string, string, string];
    const extra = box('f3', '- id: int', [0, 0, 160, 26], ROW, 'Dog');
    expect(pullOf(rows)).toBe(text);
    expect(save(text, from, text)).toMatchObject({ text, xml: from, warnings: [] });
    expect(pullOf([f1, f2, extra, rule, m1])).toBe(
      text.replace('  # age: int\r\n', '  # age: int\r\n  - id: int\r\n'),
    );
    expect(pullOf([f1, rule, m1])).toBe(text.replace('  # age: int\r\n', ''));
    expect(pullOf([f1, f2, rule, m1.replace('bark', 'run')])).toBe(text.replace('bark', 'run'));
    expect(diagram(pullOf([f2, f1, rule, m1])).nodes[0]?.members?.slice(0, 2)).toEqual([
      '# age: int',
      '+ name: String',
    ]);
    expect(pull(wrap(frame()), TEXT, TEXT).text).toContain('@class');
    expect(members(pull(wrap(frame()), TEXT, TEXT).text)).toEqual([]);
    expect(pull(source, 'Dog [Dog]  @class\n', 'Dog [Dog]  @class\n').text).toBe(TEXT);
    expect(pull(source, '', '').text.trim()).toBe(TEXT.trim());
  });

  // @verifies SPEC-PUL-013
  it('UT-CLS-08 テキストと図で別の行を変えたら両方を残し、同じ行ならテキストを使って知らせる', () => {
    const figure = source.replace('+ bark(): void', '+ run(): void');
    const both = save(TEXT.replace('# age: int', '# age: long'), figure);
    const merged = TEXT.replace('int', 'long').replace('bark', 'run');
    expect(both).toMatchObject({ text: merged, warnings: [] });
    expect(extract(both.xml).text).toBe(merged);

    const extra = box('m2', '+ sit()', [0, 112, 160, 26], ROW, 'Dog');
    const grown = wrap([frame(), ...rows, extra].join('\n'));
    const ends = save(TEXT.replace('void\n', 'void\n  + run()\n'), grown);
    expect(ends).toMatchObject({
      text: TEXT.replace('void\n', 'void\n  + run()\n  + sit()\n'),
      warnings: [],
    });
    // 両方で同じ行を足した
    const same = save(TEXT.replace('void\n', 'void\n  + sit()\n'), grown);
    expect(same).toMatchObject({ text: TEXT.replace('void\n', 'void\n  + sit()\n'), xml: grown });

    const mine = TEXT.replace('bark', 'howl');
    const clash = save(mine, figure);
    expect(clash.text).toBe(mine);
    expect(clash.warnings).toHaveLength(1);
    expect(extract(clash.xml).text).toBe(mine);
  });

  // @verifies SPEC-PUL-013 SPEC-PAT-032
  it('UT-CLS-09 グループで書いた前からのテキストは使え、@class に書き直しても図は変わらない', () => {
    const old =
      'group Dog [Dog] {\n  f1 [+ name: String]  @text\n  f2 [# age: int]  @text\n  m1 [+ bark(): void]  @text\n}\n';
    expect(save(old, source, old)).toMatchObject({ text: old, xml: source, warnings: [] });
    expect(save(TEXT, source, old)).toMatchObject({ text: TEXT, xml: source, warnings: [] });
  });

  // @verifies SPEC-PUL-013 SPEC-PAT-032
  it('UT-CLS-10 図で形が崩れたらグループに書き直し、テキストでも変えていれば消さずに知らせる', () => {
    const broken = wrap([frame(), ...rows, box('x', 'Box', [0, 112], 'html=1;', 'Dog')].join('\n'));
    const out = save(TEXT, broken);
    expect(out).toMatchObject({ xml: broken, warnings: [] });
    expect(out.text).toContain('group Dog');
    const mine = TEXT.replace('int', 'long');
    const kept = save(mine, broken);
    expect(kept).toMatchObject({ text: mine, xml: broken });
    expect(kept.warnings).toHaveLength(2);
  });

  // @verifies SPEC-PUL-013 SPEC-PAT-032
  it('UT-CLS-11 ほかの形との間で変えても、名前・色・位置が残り、部品を残さない', () => {
    const forms = [
      TEXT,
      'Dog [Dog]  @class\n',
      'Dog [Dog]  @rounded\n',
      'Dog [Dog]  @block\n',
      'Dog [Dog]  @requirement {\n  id: 1\n  text: T\n}\n',
    ];
    for (const from of forms) {
      const xml = patch('', diagram(from)).xml;
      for (const to of forms) {
        const result = patch(xml, diagram(to), diagram(from));
        expect(result.warnings).toEqual([]);
        expect(extract(result.xml).text, `${from} → ${to}`).toBe(to);
        expect(pull(result.xml, from, from)).toMatchObject({ text: to, conflicts: [] });
      }
    }
    const plain = DrawioFile.parse(
      patch(source, diagram('Dog [Dog] @rounded\n'), diagram(TEXT)).xml,
    );
    expect(plain.cells.get('Dog')?.style).toContain('fillColor=lightblue');
    expect(plain.cells.get('Dog')?.rect).toMatchObject({ x: 40, y: 60 });
  });
});
