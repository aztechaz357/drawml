import { describe, expect, it } from 'vitest';
import { completeId } from '../../src/core/complete';
import { DrawioFile } from '../../src/core/drawio';
import { extract } from '../../src/core/extract';
import { format } from '../../src/core/formatter';
import { parse } from '../../src/core/parser';
import { patch } from '../../src/core/patch';
import { pull } from '../../src/core/pull';
import { mentions } from '../../src/core/rename';
import { box, compress, line, wrap } from '../fixtures';

const fields = 'R1 [Speed] @requirement {\n  id: REQ-1\n  text: Hold 3000 rpm\n}\n';
const diagram = (text: string) => {
  const result = parse(text);
  expect(result.errors).toEqual([]);
  return result.diagram;
};

// パレットの Requirement。新規作成の実装を使わずに組み立てる。
const parts = [
  box('R1', '', [40, 60, 200, 100], 'childLayout=stackLayout;horizontalStack=0;fillColor=blue;'),
  box('head', '&lt;&lt;requirement&gt;&gt;', [0, 0, 200, 16], 'html=1;', 'R1'),
  box('name', 'Speed', [0, 16, 200, 18], 'html=1;fontStyle=1;', 'R1'),
  box('rule', '', [0, 34, 200, 8], 'line;strokeWidth=0.25;', 'R1'),
  box('body', 'text="Hold 3000 rpm"', [0, 42, 200, 16], 'html=1;align=left;', 'R1'),
  box('ident', '<b>Id="REQ-1"</b>', [0, 58, 200, 16], 'html=1;', 'R1'),
  box('space', '', [0, 74, 200, 26], 'html=1;', 'R1'),
];
const source = wrap(parts.join('\n'));

describe('SysML 要求図', () => {
  // @verifies SPEC-DSL-011
  it('UT-SYS-01 要求をグループ内でも一つのノードとして読み、値の改行と記号を保つ', () => {
    const text =
      'group g {\n  R1 [速さ] @requirement {\n    text: a: "b"\\n<3 & 4\n    # note\n    id: 42\n  }\n}\nT [試験] @testCase\nM [本体] @block\nM -> R1\n';
    const d = diagram(text);
    expect(d.nodes).toHaveLength(4);
    expect(d.nodes[1]).toMatchObject({
      id: 'R1',
      parent: 'g',
      group: false,
      shape: 'requirement',
      requirement: { id: '42', text: 'a: "b"\n<3 & 4' },
    });
    expect(diagram(format(d))).toEqual(d);
    expect(
      mentions(text)
        .filter((m) => m.id === 'R1')
        .map((m) => m.line),
    ).toEqual([1, 9]);
    expect(diagram(extract(patch('', d).xml).text)).toEqual(d);
  });

  // @verifies SPEC-DSL-011
  it('UT-SYS-02 欄の不足・重複・誤記と括弧の誤りをその行で知らせる', () => {
    for (const [text, line] of [
      ['R [r] @requirement', 1],
      ['T [t] @testCase {', 1],
      [fields.replace('id:', 'iid:'), 2],
      [fields.replace('text:', 'id:'), 3],
      [fields.replace('  text: Hold 3000 rpm\n', ''), 3],
      [fields.replace('}', ''), 1],
      [fields.replace('id: REQ-1', 'x [x]'), 2],
    ] as const)
      expect(
        parse(text).errors.map((e) => e.line),
        text,
      ).toContain(line);
  });

  // @verifies SPEC-EXT-011 SPEC-PAT-001
  it('UT-SYS-03 部品を隠して要求を取り出し、圧縮の有無によらず無変更なら全ての文字を保つ', () => {
    for (const xml of [source, compress(source)]) {
      const out = extract(xml);
      expect(out.hidden).toBe(0);
      expect(diagram(out.text)).toEqual(diagram(fields));
      expect(out.xml).toBe(xml);
      expect(patch(xml, diagram(out.text))).toMatchObject({ changed: false, xml });
    }
    const connected = extract(
      wrap([...parts, box('m', 'Motor', [0, 0]), line('e', 'm', 'R1')].join('\n')),
    );
    expect(connected.text).toContain('m -> R1');
  });

  // @verifies SPEC-PAT-026
  it('UT-SYS-04 要求の名前・id・本文のうち、編集した欄だけを書き換える', () => {
    for (const [from, to] of [
      ['Speed', 'Power'],
      ['REQ-1', 'REQ-2'],
      ['3000', '2000'],
    ] as const) {
      const result = patch(source, diagram(fields.replace(from, to)), diagram(fields));
      expect(result.xml).toBe(source.replace(from, to));
    }
  });

  // @verifies SPEC-EXT-011
  it('UT-SYS-05 部品の欠落・追加・配線や書式違いはグループのままにする', () => {
    for (const cells of [
      parts.slice(0, -1),
      [...parts, box('other', 'more', [0, 0], '', 'R1')],
      [...parts, line('e', 'name', 'R1')],
      [...parts, box('nested', 'n', [0, 0], '', 'body')],
    ]) {
      expect(extract(wrap(cells.join('\n'))).text).toContain('group R1');
    }
    for (const xml of [
      source.replace('text=', 'note='),
      source.replace('line;', 'ellipse;'),
      source.replace('id="space" value=""', 'id="space" value="notes"'),
    ]) {
      expect(extract(xml).text).toContain('group R1');
    }
  });

  // @verifies SPEC-PAT-026 SPEC-EXT-011
  it('UT-SYS-06 要求・試験・ブロックを積み重ねた部品で作り、削除時に部品を残さない', () => {
    const d = diagram(`${fields}T [Check] @testCase\nM [Motor] @block\nM -> R1\n`);
    const xml = patch('', d).xml;
    const file = DrawioFile.parse(xml);
    expect(file.children('R1').map((c) => [c.rect.y, c.rect.height])).toEqual([
      [0, 16],
      [16, 18],
      [34, 8],
      [42, 16],
      [58, 16],
      [74, 26],
    ]);
    expect(file.children('R1').map((c) => c.label)).toEqual([
      '&lt;&lt;requirement&gt;&gt;',
      'Speed',
      '',
      'text="Hold 3000 rpm"',
      'Id="REQ-1"',
      '',
    ]);
    for (const id of ['T', 'M']) expect(file.children(id)).toHaveLength(4);
    expect(diagram(extract(xml).text)).toEqual(d);
    expect(DrawioFile.parse(patch(xml, diagram(''), d).xml).cells.size).toBe(2);
  });

  // @verifies SPEC-PUL-008
  it('UT-SYS-07 図から欄ごとに取り込み、コメント・字下げ・テキスト側の編集を残す', () => {
    const text = fields.replace('  id:', '  # note\n  id:  ').replaceAll('\n', '\r\n');
    const mine = text.replace('3000', '4000');
    const changed = source.replace('REQ-1', 'REQ-2').replace('Speed', 'Motor');
    const out = pull(changed, mine, text);
    expect(out.text).toBe(mine.replace('REQ-1', 'REQ-2').replace('Speed', 'Motor'));
    expect(out.conflicts).toEqual([]);
    expect(patch(out.xml, diagram(out.text), diagram(out.base)).xml).toBe(
      changed.replace('3000', '4000'),
    );
    expect(pull(source.replace('3000', '5000'), mine, text).conflicts).toHaveLength(1);
    expect(diagram(pull(source, '', '').text)).toEqual(diagram(fields));
    expect(pull('', text, text).text.trim()).toBe('');
    expect(pull('', mine, text).text).toBe(mine);
  });

  // @verifies SPEC-PUL-008 SPEC-PAT-026
  it('UT-SYS-08 従来のグループ表記は維持し、隠れた部品の id で上書きしない', () => {
    const raw =
      'group R1 [] {\nhead [<<requirement>>]\nname [Speed]\nbody [text="Hold 3000 rpm"]\nident [Id="REQ-1"]\n}\n';
    expect(pull(source, raw, raw).text).toBe(raw);
    expect(patch(source, diagram(raw), diagram(raw)).xml).toBe(source);
    const collision = patch(source, diagram(`${fields}head [別物]\n`), diagram(fields));
    expect(collision.xml).toBe(source);
    expect(collision.warnings).toHaveLength(1);
  });

  // @verifies SPEC-PUL-008 SPEC-PAT-026
  it('UT-SYS-09 グループ表記を @requirement に書き直しても、図は変わらない', () => {
    const raw =
      'group R1 [] {\nhead [<<requirement>>]\nname [Speed]\nbody [text="Hold 3000 rpm"]\nident [Id="REQ-1"]\n}\n';
    expect(patch(source, diagram(fields), diagram(raw))).toMatchObject({
      xml: source,
      changed: false,
    });
    const pulled = pull(source, fields, raw);
    expect(pulled).toMatchObject({ text: fields, xml: source, conflicts: [] });
    expect(patch(pulled.xml, diagram(pulled.text), diagram(pulled.base)).xml).toBe(source);
  });

  // @verifies SPEC-PUL-008 SPEC-PAT-026
  it('UT-SYS-10 図で形が崩れたらグループに書き直し、テキストでも変えていれば部品を消さずに知らせる', () => {
    const broken = wrap([...parts, box('extra', 'More', [0, 100], '', 'R1')].join('\n'));
    const out = pull(broken, fields, fields);
    expect(out.text).toContain('group R1');
    expect(out.text).toContain('extra [More]');
    expect(out.text).not.toContain('id: REQ-1');
    expect(patch(out.xml, diagram(out.text), diagram(out.base)).xml).toBe(broken);

    const mine = fields.replace('3000', '4000');
    const kept = pull(broken, mine, fields);
    expect(kept.text).toBe(mine);
    expect(kept.conflicts).toHaveLength(1);
    const applied = patch(kept.xml, diagram(kept.text), diagram(kept.base));
    expect(applied.xml).toBe(broken);
    expect(applied.warnings).toHaveLength(1);
    expect(pull(broken, mine, kept.base).text).toBe(mine);
  });

  // @verifies SPEC-PAT-026
  it('UT-SYS-11 長い要求は折り返して収め、書き換えて長くなったら下の部品をずらす', () => {
    const long = '定格負荷で回転数を保つ。'.repeat(12);
    const rows = (xml: string) =>
      DrawioFile.parse(xml)
        .children('R1')
        .map((c) => c.rect);
    const isStacked = (xml: string) => {
      const list = rows(xml);
      list.forEach((r, i) => {
        const above = list[i - 1];
        expect(r.y).toBe(above ? above.y + above.height : 0);
      });
      const frame = DrawioFile.parse(xml).cells.get('R1')?.rect;
      expect(frame?.height).toBe(list.reduce((sum, r) => sum + r.height, 0));
      return frame;
    };
    const made = patch('', diagram(fields.replace('Hold 3000 rpm', long))).xml;
    expect(isStacked(made)?.width).toBeLessThanOrEqual(320);
    expect(rows(made)[3]?.height).toBeGreaterThan(48);

    const grown = patch(
      source,
      diagram(fields.replace('Hold 3000 rpm', long)),
      diagram(fields),
    ).xml;
    expect(isStacked(grown)).toMatchObject({ x: 40, y: 60, width: 200 });
    expect(rows(grown)[3]?.height).toBeGreaterThan(80);
  });

  // @verifies SPEC-PAT-026 SPEC-PUL-008
  it('UT-SYS-12 種類を変えると、テキストからも図からも、余分な欄や部品を残さない', () => {
    const plain = 'R1 [Speed]  @rounded\n';
    const test = 'R1 [Speed]  @testCase\n';
    const shapes = [fields.replace(' @', '  @'), test, plain];
    for (const from of shapes) {
      const xml = patch('', diagram(from)).xml;
      for (const to of shapes) {
        const result = patch(xml, diagram(to), diagram(from));
        expect(result.warnings).toEqual([]);
        expect(extract(result.xml).text, `${from} → ${to}`).toBe(to);
        expect(pull(result.xml, from, from)).toMatchObject({ text: to, conflicts: [] });
      }
    }
    // 色と位置は残す
    const testCase = patch(source, diagram(test), diagram(fields)).xml;
    expect(DrawioFile.parse(testCase).cells.get('R1')?.style).toContain('fillColor=blue');
    expect(DrawioFile.parse(testCase).cells.get('R1')?.rect).toMatchObject({ x: 40, y: 60 });
  });

  // @verifies SPEC-DSL-011
  it('UT-SYS-13 要求の中では id の候補を出さず、閉じた後では出す', () => {
    const text = 'a [A]\nR1 [Speed] @requirement {\n  id: 1\n  te\n}\n';
    expect(completeId(text, 2, 4)).toBeUndefined();
    expect(completeId(text, 3, 4)).toBeUndefined();
    expect(completeId(text, 5, 0)?.nodes.map((n) => n.id)).toEqual(['a', 'R1']);
  });
});
