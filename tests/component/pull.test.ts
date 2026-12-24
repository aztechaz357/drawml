import { describe, expect, it } from 'vitest';
import { DrawioFile } from '../../src/core/drawio';
import { extract } from '../../src/core/extract';
import { parse } from '../../src/core/parser';
import { patch } from '../../src/core/patch';
import { pull } from '../../src/core/pull';
import { box, line, SAMPLE, SWIMLANE } from '../fixtures';

const TEXT = `# 全体の構成
client   [Web Browser]

# 裏側
group backend [Backend] {
  # 入口
  api  [API]   @rounded
  db   [DB]    @cylinder
}

client -> api : HTTPS
# 保存
api   --> db  : SQL
`;
const add = (xml: string, cells: string) => xml.replace('      </root>', `${cells}\n      </root>`);
const run = (xml: string, text = TEXT, base: string | undefined = TEXT) => pull(xml, text, base);
const edit = (from: string, to: string) => {
  expect(TEXT).toContain(from);
  return TEXT.replace(from, to);
};

describe('図の変更をテキストに戻す', () => {
  // @verifies SPEC-PUL-001
  it('UT-PUL-01 違いがなければ、テキストも図も変えない', () => {
    expect(run(SAMPLE)).toMatchObject({ text: TEXT, xml: SAMPLE, conflicts: [] });
    expect(run(SAMPLE, TEXT.replace(/\n/g, '\r\n')).text).toBe(TEXT.replace(/\n/g, '\r\n'));
  });

  // @verifies SPEC-PUL-001
  it('UT-PUL-02 ラベル・形・矢印の変更は、その行のその部分だけを変える', () => {
    const xml = SAMPLE.replace('value="DB"', 'value="Aurora&lt;br&gt;v2"')
      .replace('shape=cylinder3;', 'shape=hexagon;')
      .replace('value="HTTPS"', 'value="gRPC"')
      .replace('dashed=1;', 'startArrow=classic;');
    expect(run(xml).text).toBe(
      edit('[DB]    @cylinder', '[Aurora\\nv2]    @hexagon')
        .replace(': HTTPS', ': gRPC')
        .replace('api   --> db', 'api   <-> db'),
    );
  });

  // @verifies SPEC-PUL-001
  it('UT-PUL-03 形とラベルが付いたり消えたりしたとき', () => {
    const xml = SAMPLE.replace('rounded=1;', '')
      .replace('value="HTTPS"', 'value=""')
      .replace('value="Web Browser" style="', 'value="Web Browser" style="ellipse;');
    const text = run(xml).text;
    expect(text).toContain('  api  [API]\n');
    expect(text).toContain('client -> api\n');
    expect(text).toContain('client   [Web Browser]  @ellipse\n');
  });

  // @verifies SPEC-PUL-002
  it('UT-PUL-04 足したものを、所属に合う場所に足す', () => {
    const xml = add(
      SAMPLE,
      [
        box('cache', 'Cache', [0, 0], 'html=1;', 'backend'),
        box('ext', '外部', [0, 400, 300, 200], SWIMLANE),
        box('mail', 'メール', [0, 0], 'ellipse;html=1;', 'ext'),
        line('e8', 'api', 'mail', '通知', 'html=1;'),
      ].join('\n'),
    );
    expect(run(xml).text).toBe(
      `${edit(
        '@cylinder\n}\n',
        '@cylinder\n  cache [Cache]\n}\n\ngroup ext [外部] {\n  mail [メール]  @ellipse\n}\n',
      )}api -> mail : 通知\n`,
    );
  });

  // @verifies SPEC-PUL-002
  it('UT-PUL-05 空のテキストにも足せる', () => {
    const r = pull(SAMPLE, '', '');
    expect(parse(r.text).diagram).toEqual(parse(extract(SAMPLE).text).diagram);
  });

  // @verifies SPEC-PUL-003
  it('UT-PUL-06 消したものの行を消し、コメントは残す', () => {
    const xml = patch(
      SAMPLE,
      parse(
        'client [Web Browser]\ngroup backend [Backend] {\napi [API] @rounded\n}\nclient -> api : HTTPS',
      ).diagram,
      parse(TEXT).diagram,
    ).xml;
    const expected = edit('  db   [DB]    @cylinder\n', '').replace('api   --> db  : SQL\n', '');
    expect(run(xml).text).toBe(expected);
    expect(pull(xml, TEXT, undefined).text).toBe(TEXT);
  });

  // @verifies SPEC-PUL-003
  it('UT-PUL-07 グループを消すと、枠の行だけが消えて中身は外に出る', () => {
    const base = parse(TEXT).diagram;
    const flat = structuredClone(base);
    flat.nodes = flat.nodes.filter((n) => n.id !== 'backend').map((n) => ({ ...n, parent: null }));
    const r = run(patch(SAMPLE, flat, base).xml);
    expect(r.text).toContain('# 裏側\n# 入口\napi  [API]   @rounded\ndb   [DB]    @cylinder\n');
    expect(r.text).not.toContain('}');
  });

  // @verifies SPEC-PUL-004
  it('UT-PUL-08 所属を変えると、行が移る', () => {
    const into = SAMPLE.replace(/(id="client"[^>]*parent=)"1"/, '$1"backend"');
    expect(run(into).text).toBe(
      edit('client   [Web Browser]\n', '').replace(
        '@cylinder\n',
        '@cylinder\n  client   [Web Browser]\n',
      ),
    );
    const out = SAMPLE.replace(/(id="db"[^>]*parent=)"backend"/, '$1"1"');
    expect(run(out).text).toBe(
      edit('  db   [DB]    @cylinder\n}\n', '}\ndb   [DB]    @cylinder\n'),
    );
  });

  // @verifies SPEC-PUL-004
  it('UT-PUL-09 id だけの行で入れているときは、その行を移す', () => {
    const text = 'a [A]\ngroup g [G] {\n  a\n}\ngroup h [H] {\n}\n';
    const xml = patch('', parse(text).diagram).xml.replace(/(id="a"[^>]*parent=)"g"/, '$1"h"');
    expect(run(xml, text, text).text).toBe('a [A]\ngroup g [G] {\n}\ngroup h [H] {\n  a\n}\n');
  });

  // @verifies SPEC-PUL-002
  it('UT-PUL-10 ノードに別の図形を入れると、グループになる', () => {
    const xml = add(SAMPLE, box('tab', 'Tab', [0, 0], 'html=1;', 'client'));
    expect(run(xml).text).toContain('group client [Web Browser] {\n  tab [Tab]\n}\n');
  });

  // @verifies SPEC-PUL-005
  it('UT-PUL-11 両方で変えたら、テキスト側を残して知らせる', () => {
    const xml = SAMPLE.replace('value="DB"', 'value="Aurora"').replace(
      'value="API"',
      'value="API2"',
    );
    const r = run(xml, edit('[DB]', '[MySQL]'));
    expect(r.text).toBe(edit('[DB]', '[MySQL]').replace('[API]', '[API2]'));
    expect(r.conflicts).toEqual([
      '「db」のラベルはテキストと図の両方で変わったため、テキスト側を使います',
    ]);
    expect(run(xml, edit('[DB]', '[Aurora]')).conflicts).toEqual([]);
  });

  // @verifies SPEC-PUL-005
  it('UT-PUL-12 図で消したものに、テキスト側で矢印を足していたら残す', () => {
    const gone = patch(
      SAMPLE,
      parse(
        'client [Web Browser]\ngroup backend [Backend] {\napi [API] @rounded\n}\nclient -> api : HTTPS',
      ).diagram,
      parse(TEXT).diagram,
    ).xml;
    const r = run(gone, `${TEXT}client -> db\n`);
    expect(r.text).toContain('db   [DB]');
    expect(r.text).toContain('client -> db');
    expect(r.text).not.toContain(': SQL');
    expect(r.conflicts).toEqual([
      '「db」は図で消されていますが、テキスト側で使っているため残します',
    ]);
  });

  // @verifies SPEC-PUL-005
  it('UT-PUL-13 テキストで消したものは、戻さない', () => {
    const text = edit('  db   [DB]    @cylinder\n', '').replace('api   --> db  : SQL\n', '');
    const xml = add(SAMPLE.replace('value="DB"', 'value="X"'), line('e7', 'client', 'db'));
    expect(run(xml, text).text).toBe(text);
  });

  // @verifies SPEC-PUL-001
  it('UT-PUL-14 矢印のつなぎ替えは、同じ行を変える', () => {
    const xml = SAMPLE.replace('source="client" target="api"', 'source="client" target="db"');
    expect(run(xml).text).toBe(edit('client -> api', 'client -> db'));
  });

  // @verifies SPEC-PUL-006
  it('UT-PUL-15 読みにくい id を、テキストの id とぶつからないように付け替える', () => {
    const id = 'sXNEuXzzyyvOhFIzrWbD-4';
    const xml = add(SAMPLE, box(id, 'Cache'));
    const r = run(xml, `${TEXT}cache [別物]\n`);
    expect(r.text).toContain('cache_2 [Cache]');
    expect(DrawioFile.parse(r.xml).cells.has('cache_2')).toBe(true);
    expect(r.xml).not.toContain(id);
    expect(pull(r.xml, r.text, r.base)).toMatchObject({ text: r.text, xml: r.xml, conflicts: [] });
  });

  // @verifies SPEC-PUL-003
  it('UT-PUL-16 ラベルが空のノードを、消えたものと間違えない', () => {
    const text = 'a []\nb [B]\n';
    const xml = patch('', parse(text).diagram).xml;
    const r = run(xml, text, text);
    expect(r.text).toBe(text);
    const removed = patch(r.xml, parse('b [B]').diagram, parse(r.base).diagram).xml;
    expect(DrawioFile.parse(removed).cells.has('a')).toBe(false);
  });

  // @verifies SPEC-PUL-002 SPEC-PAT-002 SPEC-EXT-004
  it('UT-PUL-17 前の版で出ていなかったラベルのない図形は、行を足し、図から消さない', () => {
    const cells = [
      box('2', '', [0, 300], 'shape=cylinder3;html=1;fillColor=#ff0000;'),
      box('deco', '', [240, 160], 'ellipse;html=1;', 'backend'),
    ];
    const xml = add(SAMPLE, cells.join('\n'));
    const save = (text: string, from: string, base?: string) => {
      const pulled = pull(from, text, base);
      const next = patch(pulled.xml, parse(pulled.text).diagram, parse(pulled.base).diagram);
      expect([...pulled.conflicts, ...next.warnings]).toEqual([]);
      return { text: pulled.text, xml: next.xml };
    };
    const kept = xml.replace('id="2"', 'id="cylinder"');
    const added = edit('@cylinder\n}', '@cylinder\n  deco []  @ellipse\n}');
    for (const base of [TEXT, undefined]) {
      const first = save(TEXT, xml, base);
      expect(first.xml).toBe(kept);
      expect(first.text).toContain(added.slice(0, added.indexOf('}')));
      expect(first.text).toContain('\ncylinder []  @cylinder\n');
      expect(save(first.text, first.xml, first.text)).toEqual(first);
    }
    // 前の版のテキストから、グループごと消して保存しても残る
    const without = 'client   [Web Browser]\n';
    const rest = DrawioFile.parse(save(without, xml, TEXT).xml);
    expect(rest.cells.has('backend')).toBe(false);
    expect(rest.cells.has('deco') && rest.cells.has('cylinder')).toBe(true);
    // 行が出た後に消せば、図からも消える
    const { text, xml: now } = save(TEXT, xml, TEXT);
    const gone = save(text.replace(/cylinder \[\].*\n/, ''), now, text);
    expect([...DrawioFile.parse(gone.xml).cells.keys()]).not.toContain('cylinder');
    expect(gone.xml).toContain('id="deco"');
    // ラベルと形を変え、矢印をつなぐ
    const edited = save(
      `${text.replace('deco []  @ellipse', 'deco [印]  @cloud')}\ncylinder -> deco\n`,
      now,
      text,
    );
    const file = DrawioFile.parse(edited.xml);
    expect(file.cells.get('deco')).toMatchObject({ label: '印' });
    expect(file.cells.get('deco')?.style).toContain('cloud');
    expect(edited.xml).toContain('source="cylinder" target="deco"');
    expect(edited.xml).toContain('fillColor=#ff0000');
  });
});
