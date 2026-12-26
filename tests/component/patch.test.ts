import { describe, expect, it } from 'vitest';
import { DrawioFile, type Rect } from '../../src/core/drawio';
import { extract } from '../../src/core/extract';
import { parse } from '../../src/core/parser';
import { patch } from '../../src/core/patch';
import { autoLine } from '../../src/core/router';
import { box, compress, line, SAMPLE, SWIMLANE, wrap } from '../fixtures';

const TEXT = extract(SAMPLE).text;
const read = (text: string) => {
  const r = parse(text);
  expect(r.errors).toEqual([]);
  return r.diagram;
};
/** テキストを base から next に変えて保存したときの結果。 */
const save = (xml: string, next: string, base?: string) =>
  patch(xml, read(next), base === undefined ? undefined : read(base));
const edit = (from: string, to: string) => {
  expect(TEXT).toContain(from);
  return TEXT.replace(from, to);
};
const cell = (xml: string, id: string) => {
  const c = DrawioFile.parse(xml).cells.get(id);
  if (!c) throw new Error(`${id} がない`);
  return c;
};
const at = (xml: string, id: string) => {
  const f = DrawioFile.parse(xml);
  return f.absolute(f.cells.get(id) as NonNullable<ReturnType<typeof f.cells.get>>);
};
const changedLines = (a: string, b: string) => {
  const before = new Set(a.split('\n'));
  return b.split('\n').filter((l) => !before.has(l));
};
const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const inside = (a: Rect, b: Rect) =>
  a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height;

const routedEdges = (xml: string) =>
  [...DrawioFile.parse(xml).cells.values()]
    .filter((c) => c.isEdge && c.points.length > 0)
    .map((c) => `${c.ref('source')}>${c.ref('target')}`);
/** 折れ点をつないだ線か、Draw.io が自動で引く線が、図形の中を通らないことを確かめる。 */
const expectClear = (xml: string, shapes: string[], except: string[] = []) => {
  const f = DrawioFile.parse(xml);
  for (const e of f.cells.values()) {
    if (!e.isEdge || except.includes(e.id)) continue;
    const parent = f.cells.get(e.ref('parent') ?? '');
    const o = parent?.isVertex ? f.absolute(parent) : { x: 0, y: 0 };
    const end = (name: 'source' | 'target') => at(xml, e.ref(name) as string);
    const p =
      e.points.length > 0
        ? e.points.map(({ x, y }) => ({ x: x + o.x, y: y + o.y }))
        : autoLine(end('source'), end('target'));
    for (let i = 1; i < p.length; i++) {
      const [s, t] = [p[i - 1], p[i]] as [{ x: number; y: number }, { x: number; y: number }];
      const segment = {
        x: Math.min(s.x, t.x),
        y: Math.min(s.y, t.y),
        width: Math.abs(s.x - t.x),
        height: Math.abs(s.y - t.y),
      };
      for (const id of shapes) expect(overlaps(segment, at(xml, id)), `${e.id} ${id}`).toBe(false);
    }
  }
};

describe('変えたところだけを書き換える', () => {
  // @verifies SPEC-PAT-001
  it('UT-PAT-01 ラベルを変えると、その 1 行だけが変わる', () => {
    const r = save(SAMPLE, edit('[API]', '[API <v2>\\n新]'), TEXT);
    const lines = changedLines(SAMPLE, r.xml);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('value="API &amp;lt;v2&amp;gt;&lt;br&gt;新"');
    expect(r.xml.split('\n')).toHaveLength(SAMPLE.split('\n').length);
  });

  // @verifies SPEC-PAT-001
  it('UT-PAT-02 矢印のラベルを変えても、色と線の曲がりは残る', () => {
    const r = save(SAMPLE, edit(': HTTPS', ': gRPC'), TEXT);
    expect(changedLines(SAMPLE, r.xml)).toHaveLength(1);
    expect(r.xml).toContain('value="gRPC"');
  });

  // @verifies SPEC-PAT-002
  it('UT-PAT-03 変更がなければ 1 文字も変えない', () => {
    expect(save(SAMPLE, TEXT, TEXT).xml).toBe(SAMPLE);
    expect(save(SAMPLE, TEXT).xml).toBe(SAMPLE);
    expect(save(compress(SAMPLE), TEXT, TEXT).xml).toBe(compress(SAMPLE));
    expect(save(SAMPLE, `# メモ\n${TEXT}`, TEXT)).toEqual({
      xml: SAMPLE,
      changed: false,
      warnings: [],
      pushed: 0,
    });
  });

  // @verifies SPEC-PAT-004
  it('UT-PAT-04 矢印の向きと形を変えても、色は残る', () => {
    const next = edit('client -> api', 'client <--> api').replace('@cylinder', '@hexagon');
    const r = save(SAMPLE, next, TEXT);
    expect(extract(r.xml).text).toBe(next);
    expect(cell(r.xml, 'e1').style).toContain('strokeColor=#FF0000');
    expect(cell(r.xml, 'db').style).toContain('fillColor=cornsilk');
    expect(cell(r.xml, 'db').rect).toEqual(cell(SAMPLE, 'db').rect);
  });

  // @verifies SPEC-PAT-004
  it('UT-PAT-05 形を書かないときは、図の形を変えない', () => {
    expect(save(SAMPLE, edit('  @cylinder', ''), TEXT).xml).toBe(SAMPLE);
  });

  // @verifies SPEC-PAT-005
  it('UT-PAT-06 矢印の先を変えると、同じ線をつなぎ替える', () => {
    const r = save(SAMPLE, edit('client -> api', 'client -> db'), TEXT);
    const e = cell(r.xml, 'e1');
    expect([e.ref('source'), e.ref('target')]).toEqual(['client', 'db']);
    expect(e.style).toContain('strokeColor=#FF0000');
    expect(DrawioFile.parse(r.xml).cells.size).toBe(DrawioFile.parse(SAMPLE).cells.size);
  });

  // @verifies SPEC-PAT-005
  it('UT-PAT-07 同じ 2 つの間の矢印を、ラベルで見分ける', () => {
    const xml = wrap(
      [box('a', 'A'), box('b', 'B'), line('e1', 'a', 'b', 'x'), line('e2', 'a', 'b', 'y')].join(
        '\n',
      ),
    );
    const base = extract(xml).text;
    const r = save(xml, base.replace('a -> b : x\n', ''), base);
    const ids = [...DrawioFile.parse(r.xml).cells.keys()];
    expect(ids).toContain('e2');
    expect(ids).not.toContain('e1');
  });

  // @verifies SPEC-PAT-017
  it('UT-PAT-08 一部だけの装飾が消えるときは知らせる', () => {
    const xml = wrap(box('a', 'A <b>太字</b>'));
    expect(save(xml, 'a [B]', 'a [A 太字]').warnings).toEqual([
      '「a」のラベルの、一部だけの装飾（太字・色など）が消えました',
    ]);
  });
});

describe('グループの移動', () => {
  // @verifies SPEC-PAT-003
  it('UT-PAT-10 グループから出しても、見た目の位置は変わらない', () => {
    const next = edit('  db  [DB]  @cylinder\n', '').replace(
      '\ngroup',
      'db [DB] @cylinder\n\ngroup',
    );
    const r = save(SAMPLE, next, TEXT);
    expect(cell(r.xml, 'db').ref('parent')).toBe('1');
    expect(at(r.xml, 'db')).toEqual(at(SAMPLE, 'db'));
  });

  // @verifies SPEC-PAT-003
  it('UT-PAT-11 グループに入れると、中に収まり、ほかと重ならない', () => {
    const next = edit('client [Web Browser]\n', '').replace(
      '  api',
      '  client [Web Browser]\n  api',
    );
    const r = save(SAMPLE, next, TEXT);
    expect(cell(r.xml, 'client').ref('parent')).toBe('backend');
    expect(inside(at(r.xml, 'client'), at(r.xml, 'backend'))).toBe(true);
    expect(overlaps(at(r.xml, 'client'), at(r.xml, 'api'))).toBe(false);
    expect(overlaps(at(r.xml, 'client'), at(r.xml, 'db'))).toBe(false);
    expect(at(r.xml, 'api')).toEqual(at(SAMPLE, 'api'));
  });

  // @verifies SPEC-PAT-003
  it('UT-PAT-12 今ある図形を新しいグループで囲むと、図形は動かず、枠がまわりにできる', () => {
    const xml = wrap([box('a', 'A', [100, 100]), box('b', 'B', [400, 250])].join('\n'));
    const r = save(xml, 'group g [G] {\na [A]\nb [B]\nc [C]\n}', 'a [A]\nb [B]');
    for (const id of ['a', 'b']) {
      expect(at(r.xml, id)).toEqual(at(xml, id));
      expect(inside(at(r.xml, id), at(r.xml, 'g'))).toBe(true);
    }
    expect(inside(at(r.xml, 'c'), at(r.xml, 'g'))).toBe(true);
    const order = [...DrawioFile.parse(r.xml).cells.keys()];
    expect(order.indexOf('g')).toBeLessThan(order.indexOf('a'));
  });

  // @verifies SPEC-PAT-003
  it('UT-PAT-13 ノードをグループに変えて、中身を足せる', () => {
    const r = save(wrap(box('a', 'A', [10, 10])), 'group a [A] {\nb [B]\n}', 'a [A]');
    expect(extract(r.xml).text).toBe('group a [A] {\n  b [B]\n}\n');
    expect(inside(at(r.xml, 'b'), at(r.xml, 'a'))).toBe(true);
  });
});

describe('Draw.io 側の変更を失わない', () => {
  const gui = SAMPLE.replace(
    '      </root>',
    `${box('memo', '図で足した', [600, 400])}\n${line('e9', 'memo', 'api', 'GUI')}\n      </root>`,
  ).replace('value="DB"', 'value="Aurora"');

  // @verifies SPEC-PAT-006
  it('UT-PAT-20 テキストから消したものだけを消す', () => {
    const next = edit('client [Web Browser]\n', '').replace('client -> api : HTTPS\n', '');
    const ids = [...DrawioFile.parse(save(gui, next, TEXT).xml).cells.keys()];
    expect(ids).toEqual(['0', '1', 'backend', 'api', 'db', 'e2', 'memo', 'e9']);
  });

  // @verifies SPEC-PAT-006
  it('UT-PAT-21 前回が分からないときは何も消さず、知らせる', () => {
    const r = save(SAMPLE, 'client [Browser]');
    expect([...DrawioFile.parse(r.xml).cells.keys()]).toEqual([
      ...DrawioFile.parse(SAMPLE).cells.keys(),
    ]);
    expect(cell(r.xml, 'client').label).toBe('Browser');
    expect(r.warnings).toEqual([
      'テキストにないものが図に 5 個あります。前回の内容が分からないため、消さずに残しました',
    ]);
  });

  // @verifies SPEC-PAT-007
  it('UT-PAT-22 図で変えたラベルは、テキストで触っていなければ残る', () => {
    const r = save(gui, edit('[API]', '[API v2]'), TEXT);
    expect(cell(r.xml, 'db').label).toBe('Aurora');
    expect(cell(r.xml, 'api').label).toBe('API v2');
  });

  // @verifies SPEC-PAT-008
  it('UT-PAT-23 図で消したものを復活させず、知らせる', () => {
    const removed = wrap(box('a', 'A'));
    const base = 'a [A]\nb [B]\na -> b';
    const r = save(removed, base.replace('[A]', '[A2]'), base);
    expect([...DrawioFile.parse(r.xml).cells.keys()]).toEqual(['0', '1', 'a']);
    expect(r.warnings).toEqual([
      '「b」は Draw.io 側で消されているため、反映しませんでした',
      '「a -> b」は Draw.io 側で消されているため、反映しませんでした',
    ]);
  });

  // @verifies SPEC-PAT-009
  it('UT-PAT-24 グループを消しても、テキストが知らない中身と線は残る', () => {
    const edgeInGroup = line('e1', 'a', 'x').replace('parent="1"', 'parent="g"');
    const xml = wrap(
      [
        box('g', 'G', [100, 50, 400, 300], SWIMLANE),
        box('a', 'A', [10, 40], 'html=1;', 'g'),
        box('x', '図で足した', [200, 40], 'html=1;', 'g'),
        edgeInGroup,
      ].join('\n'),
    );
    const r = save(xml, 'a [A]', 'group g [G] {\na [A]\n}');
    const f = DrawioFile.parse(r.xml);
    expect([...f.cells.keys()].sort()).toEqual(['0', '1', 'a', 'e1', 'x']);
    expect(at(r.xml, 'x')).toEqual(at(xml, 'x'));
    expect(at(r.xml, 'a')).toEqual(at(xml, 'a'));
    expect(r.xml).toContain('<mxPoint x="400" y="250" />');
  });

  // @verifies SPEC-PAT-006
  it('UT-PAT-25 消したノードにつながる線も消える', () => {
    const r = save(
      gui,
      edit('  api [API]  @rounded\n', '').replace(/\n(client ->|api -->).*/g, ''),
      TEXT,
    );
    const ids = [...DrawioFile.parse(r.xml).cells.keys()];
    expect(ids).toEqual(['0', '1', 'client', 'backend', 'db', 'memo']);
  });
});

describe('新しいものを置く', () => {
  // @verifies SPEC-PAT-010
  it('UT-PAT-30 つながる相手の近くに、重ならずに置く', () => {
    const next = `${TEXT}cdn [CDN]\nlog [Log]\nclient -> cdn\nclient -> log\n`;
    const r = save(SAMPLE, next, TEXT);
    const ids = ['client', 'backend', 'cdn', 'log'];
    for (const a of ids)
      for (const b of ids)
        if (a !== b) expect(overlaps(at(r.xml, a), at(r.xml, b)), `${a}/${b}`).toBe(false);
    const distance = Math.abs(at(r.xml, 'cdn').y - at(SAMPLE, 'client').y);
    expect(distance).toBeLessThan(250);
    expect(at(r.xml, 'client')).toEqual(at(SAMPLE, 'client'));
  });

  // @verifies SPEC-PAT-011
  it('UT-PAT-31 図がなければ、流れに沿って左から右に並べる', () => {
    const text = 'a [A]\nb [B]\nc [C]\nd [D]\n\na -> b\nb -> c\na -> d\nc -> a\n';
    const r = save('', text);
    const x = (id: string) => at(r.xml, id).x;
    expect(x('a')).toBeLessThan(x('b'));
    expect(x('b')).toBeLessThan(x('c'));
    expect(x('d')).toBe(x('b'));
    expect(overlaps(at(r.xml, 'b'), at(r.xml, 'd'))).toBe(false);
    expect(extract(r.xml).text).toBe(text);
  });

  // @verifies SPEC-PAT-011
  it('UT-PAT-32 グループをまたぐ矢印でも、グループごと並べる', () => {
    const text =
      'web [Web]\n\ngroup g [G] {\n  api [API]\n  db  [DB]  @cylinder\n}\n\nweb -> api : HTTPS\napi --> db\n';
    const r = save('', text);
    expect(at(r.xml, 'web').x + 120).toBeLessThan(at(r.xml, 'g').x);
    expect(at(r.xml, 'api').x).toBeLessThan(at(r.xml, 'db').x);
    for (const id of ['api', 'db']) expect(inside(at(r.xml, id), at(r.xml, 'g'))).toBe(true);
    expect(extract(r.xml).text).toBe(text);
  });

  // @verifies SPEC-PAT-012
  it('UT-PAT-33 入りきらないときは、グループを広げる', () => {
    const many = Array.from({ length: 8 }, (_, i) => `  n${i} [N${i}]`).join('\n');
    const r = save(SAMPLE, edit('  api', `${many}\n  api`), TEXT);
    const f = DrawioFile.parse(r.xml);
    const kids = f.children('backend').map((c) => c.id);
    expect(kids).toHaveLength(10);
    for (const a of kids) {
      expect(inside(at(r.xml, a), at(r.xml, 'backend')), a).toBe(true);
      for (const b of kids) if (a !== b) expect(overlaps(at(r.xml, a), at(r.xml, b))).toBe(false);
    }
    expect(at(r.xml, 'api')).toEqual(at(SAMPLE, 'api'));
  });

  // @verifies SPEC-PAT-012
  it('UT-PAT-35 囲んだ枠が中身に合わせて広がり、外の新しいノードと重ならない', () => {
    const xml = wrap(box('a', 'A', [400, 100]));
    const r = save(xml, 'group g [G] {\na [A]\nb [B]\n}\nc [C]\na -> c', 'a [A]');
    expect(inside(at(r.xml, 'b'), at(r.xml, 'g'))).toBe(true);
    expect(overlaps(at(r.xml, 'c'), at(r.xml, 'g'))).toBe(false);
  });

  // @verifies SPEC-PAT-013
  it('UT-PAT-36 列をまたぐ矢印は、間の図形を避けて通す', () => {
    const r = save(
      '',
      'group g [G] {\na [A]\nb [B]\nc [C]\n}\nm [M]\na -> b\nb -> c\na -> c : 長い\na -> m\nc -> a : 戻り\nm -> b',
    );
    expectClear(r.xml, ['a', 'b', 'c', 'm']);
  });

  // @verifies SPEC-PAT-014
  it('UT-PAT-38 今ある図に足した矢印が、図形を避ける。ほかは動かない', () => {
    const cells = ['a', 'b', 'c', 'd'].map((id, i) => box(id, id, [40 + i * 200, 100]));
    const xml = wrap(
      [...cells, box('deco', '', [440, 200, 60, 60]), line('e1', 'a', 'b')].join('\n'),
    );
    const base = extract(xml).text;
    const r = save(xml, `${base}a -> d\nd -> b : 戻り\n`, base);
    expect(routedEdges(r.xml)).toEqual(['a>b', 'a>d', 'd>b']);
    expectClear(r.xml, ['a', 'b', 'c', 'd', 'deco'], ['e1']);
    for (const id of ['a', 'b', 'c', 'd', 'deco']) expect(at(r.xml, id)).toEqual(at(xml, id));
    expect(cell(r.xml, 'e1').points).toEqual(cell(xml, 'e1').points);
  });

  // @verifies SPEC-PAT-014
  it('UT-PAT-39 つなぎ替えた矢印も避ける。グループの中に置かれた線でも位置がずれない', () => {
    const inner = line('e1', 'a', 'b', 'x').replace('parent="1"', 'parent="g"');
    const xml = wrap(
      [
        box('g', 'G', [300, 200, 800, 300], SWIMLANE),
        ...['a', 'b', 'c'].map((id, i) => box(id, id, [40 + i * 200, 100], 'html=1;', 'g')),
        inner,
      ].join('\n'),
    );
    const base = extract(xml).text;
    const r = save(xml, base.replace('a -> b', 'a -> c'), base);
    expect(routedEdges(r.xml)).toEqual(['a>c']);
    expectClear(r.xml, ['a', 'b', 'c']);
    expect(cell(r.xml, 'e1').ref('parent')).toBe('g');
  });

  // @verifies SPEC-PAT-015
  it('UT-PAT-40 間に何もなければ、折れ点を付けない', () => {
    const xml = wrap([box('a', 'A', [40, 100]), box('b', 'B', [400, 300])].join('\n'));
    expect(routedEdges(save(xml, 'a [A]\nb [B]\na -> b', 'a [A]\nb [B]').xml)).toEqual([]);
  });

  // @verifies SPEC-PAT-014
  it('UT-PAT-41 つなぐ位置が固定された線は、その位置から避ける', () => {
    const style = 'edgeStyle=orthogonalEdgeStyle;html=1;exitX=0.5;exitY=1;exitDx=0;exitDy=0;';
    const xml = wrap(
      [
        ...['a', 'b', 'c'].map((id, i) => box(id, id, [40 + i * 200, 100])),
        line('e1', 'a', 'b', '', style),
      ].join('\n'),
    );
    const r = save(xml, 'a [a]\nb [b]\nc [c]\na -> c', 'a [a]\nb [b]\nc [c]\na -> b');
    const [first] = cell(r.xml, 'e1').points;
    expect(first?.x).toBe(100);
    expect(first?.y).toBeGreaterThan(160);
    expectClear(r.xml, ['a', 'b', 'c']);
  });

  // @verifies SPEC-PAT-014
  it('UT-PAT-44 まっすぐ避けられるときは、折れ点 2 つで道を固定する', () => {
    const xml = wrap(
      [
        box('a', 'a', [0, 100, 120, 100]),
        box('b', 'b', [600, 100, 120, 100]),
        box('c', 'c', [300, 145, 120, 400]),
      ].join('\n'),
    );
    const base = 'a [a]\nb [b]\nc [c]';
    const points = cell(save(xml, `${base}\na -> b`, base).xml, 'edge-5').points;
    expect(points).toHaveLength(2);
    expect(points.map((p) => p.y)).toEqual([125, 125]);
  });

  // @verifies SPEC-PAT-014
  it('UT-PAT-42 見えない図形は避けない。折れ点で曲げられない線には付けない', () => {
    const boxes = ['a', 'b', 'c'].map((id, i) => box(id, id, [40 + i * 200, 100]));
    const base = 'a [a]\nb [b]\nc [c]';
    const hidden = wrap(boxes.join('\n').replace('id="b"', 'id="b" visible="0"'));
    expect(routedEdges(save(hidden, `${base}\na -> c`, base).xml)).toEqual([]);

    const curve = line('e1', 'a', 'b', '', 'edgeStyle=entityRelationEdgeStyle;');
    const r = save(wrap([...boxes, curve].join('\n')), `${base}\na -> c`, `${base}\na -> b`);
    expect(routedEdges(r.xml)).toEqual([]);
  });

  // @verifies SPEC-PAT-016
  it('UT-PAT-43 新しいノードを、今ある線の上に置かない', () => {
    const xml = wrap(
      [
        box('g', 'G', [100, 100, 900, 200], SWIMLANE),
        box('a', 'a', [30, 60], 'html=1;', 'g'),
        box('b', 'b', [700, 60], 'html=1;', 'g'),
        line('e1', 'a', 'b').replace(/<Array[\s\S]*<\/Array>/, ''),
      ].join('\n'),
    );
    const base = extract(xml).text;
    const r = save(xml, base.replace('  b [b]', '  b [b]\n  n [n]').concat('a -> n\n'), base);
    expect(cell(r.xml, 'n').ref('parent')).toBe('g');
    expect(inside(at(r.xml, 'n'), at(r.xml, 'g'))).toBe(true);
    expectClear(r.xml, ['a', 'b', 'n']);
  });

  // @verifies SPEC-PAT-011
  it('UT-PAT-37 1 対 1 のつながりは、グループの中へもまっすぐ引ける高さに置く', () => {
    const r = save('', 'a [A]\ngroup g [G] {\nb [B]\n}\na -> b');
    expect(at(r.xml, 'a').y).toBe(at(r.xml, 'b').y);
  });

  // @verifies SPEC-PAT-019
  it('UT-PAT-45 UML や電気の図形は、ラベルやつながりを変えても元の形のまま残す', () => {
    const resistor = 'shape=mxgraph.electrical.resistors.resistor_1;html=1;';
    const uml = 'shape=umlBoundary;align=left;html=1;';
    const inherit = 'endArrow=block;endFill=0;html=1;';
    const xml = wrap(
      [
        box('r1', 'R1 10k', [0, 0], resistor),
        box('part', 'Boundary', [300, 0], uml),
        line('e1', 'r1', 'part', '', inherit),
      ].join('\n'),
    );
    const base = extract(xml).text;
    expect(base).not.toContain('@');
    const next = `${base.replace('R1 10k', 'R1 22k').replace('Boundary', 'Core')}part -> r1\n`;
    const r = save(xml, next, base);
    expect(cell(r.xml, 'r1')).toMatchObject({ label: 'R1 22k', style: resistor });
    expect(cell(r.xml, 'part')).toMatchObject({ label: 'Core', style: uml });
    expect(cell(r.xml, 'e1').style).toBe(inherit);
  });

  // @verifies SPEC-PAT-018
  it('UT-PAT-34 線と同じ id のノードは作れないので知らせる', () => {
    expect(save(SAMPLE, `${TEXT}e1 [X]\n`, TEXT).warnings).toEqual([
      '「e1」は図の中で線の id に使われているため、反映しませんでした',
    ]);
  });
});
