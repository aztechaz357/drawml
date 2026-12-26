import { describe, expect, it } from 'vitest';
import { completeId } from '../../src/core/complete';
import { type Cell, DrawioFile } from '../../src/core/drawio';
import { extract } from '../../src/core/extract';
import { findLinks } from '../../src/core/links';
import { pullBook } from '../../src/core/pages';
import { parse } from '../../src/core/parser';
import { patch } from '../../src/core/patch';
import { pull } from '../../src/core/pull';
import { mentions, mentionsAt } from '../../src/core/rename';
import { hits } from '../../src/core/router';
import { traceRequirements } from '../../src/core/trace';
import { box, line, wrap } from '../fixtures';

const STYLE = 'html=1;endArrow=none;dashed=1;strokeColor=#FF0000;';
/** つながっていない端を持つ線。端は、図形の id か位置で渡す。 */
function loose(
  id: string,
  from: string | [number, number],
  to: string | [number, number],
  label = '',
  style = STYLE,
): string {
  const end = (name: string, at: string | [number, number]) =>
    typeof at === 'string' ? ` ${name}="${at}"` : '';
  const point = (name: string, at: string | [number, number]) =>
    typeof at === 'string'
      ? ''
      : `\n            <mxPoint x="${at[0]}" y="${at[1]}" as="${name}Point" />`;
  return `        <mxCell id="${id}" value="${label}" style="${style}" parent="1"${end('source', from)}${end('target', to)} edge="1">
          <mxGeometry relative="1" as="geometry">${point('source', from)}${point('target', to)}
          </mxGeometry>
        </mxCell>`;
}
const SHAPES = [box('note', 'Note', [200, 200]), box('idle', 'Idle', [600, 0])];
const XML = wrap(
  [
    ...SHAPES,
    loose('l1', 'note', [260, 100]),
    loose('l2', 'note', [400, 230]),
    loose('l3', [500, 30], 'idle', '注文', 'html=1;endArrow=classic;'),
    loose('l4', [0, 500], [90, 510], '', 'html=1;endArrow=classic;'),
  ].join('\n'),
);
const NODES = 'note [Note]\nidle [Idle]\n\n';
const TEXT = `${NODES}note --- ?\nnote --- ?\n? -> idle : 注文\n? -> ?\n`;

const save = (xml: string, text: string, base?: string) => {
  const { diagram, errors } = parse(text);
  expect(errors).toEqual([]);
  return patch(xml, diagram, base === undefined ? undefined : parse(base).diagram);
};
const cellOf = (xml: string, id: string) => DrawioFile.parse(xml).cells.get(id) as Cell;
const rawOf = (xml: string, id: string) =>
  new RegExp(`<mxCell id="${id}"[\\s\\S]*?</mxCell>`).exec(xml)?.[0];
const edgesOf = (xml: string) =>
  [...DrawioFile.parse(xml).cells.values()].filter((c) => c.isEdge).map((c) => c.id);
/** 図だけを変えて保存したときの、テキスト。 */
const pulled = (xml: string, text = TEXT, base = text) => pull(xml, text, base);

describe('つながっていない端', () => {
  // @verifies SPEC-EXT-020 SPEC-DSL-021 SPEC-DSL-007
  it('UT-LSE-01 つながっていない端を ? にして、線を 1 本ずつ出す。変えずに保存すると、全ての文字を保つ', () => {
    expect(extract(XML)).toMatchObject({ text: TEXT, xml: XML, hidden: 0 });
    expect(save(XML, TEXT, TEXT)).toMatchObject({ xml: XML, changed: false, warnings: [] });
    expect(pulled(XML)).toMatchObject({ text: TEXT, xml: XML, conflicts: [] });
    // ない図形を指す端も、つながっていない
    expect(extract(wrap([box('a', 'A'), line('e', 'a', 'gone')].join('\n'))).text).toBe(
      'a [A]\n\na -> ?\n',
    );
  });

  // @verifies SPEC-DSL-021 SPEC-DSL-006
  it('UT-LSE-02 ? は矢印の端にだけ書ける。インターフェースの接続には使えない', () => {
    const ok = 'a [A]\na "x" --> ?\n?->a\na 1--0..* ? : 文字\n? -satisfy-> a';
    expect(parse(ok)).toMatchObject({
      errors: [],
      diagram: {
        edges: [
          { source: 'a', target: '?', sourceLabel: 'x' },
          { source: '?', target: 'a' },
          { source: 'a', target: '?', arrow: '1--0..*', label: '文字' },
          { source: '?', target: 'a', arrow: '-satisfy->' },
        ],
      },
    });
    expect(parse('a [A]\na -(o- ?').errors).toMatchObject([{ line: 2, start: 7, end: 8 }]);
    expect(parse('a [A]\n? -o)- a').errors).toMatchObject([{ line: 2, start: 0, end: 1 }]);
    for (const text of ['? [A]', '?', 'group g [G] {\n  ?\n}', 'group ? {\n}']) {
      expect(parse(text).errors.length, text).toBeGreaterThan(0);
    }
  });

  // @verifies SPEC-PAT-006 SPEC-PAT-044
  it('UT-LSE-03 同じ書き方の行を 1 つ消すと、図の線も 1 本だけ消える', () => {
    const r = save(XML, TEXT.replace('note --- ?\n', ''), TEXT);
    expect(edgesOf(r.xml)).toHaveLength(3);
    for (const id of ['l3', 'l4']) expect(rawOf(r.xml, id)).toBe(rawOf(XML, id));
  });

  // @verifies SPEC-PAT-044 SPEC-PAT-005
  it('UT-LSE-04 ? を id に書き換えると、その行の線の端だけがつながる。見た目とラベルは残る', () => {
    const [first, second] = ['note --- idle\nnote --- ?', 'note --- ?\nnote --- idle'];
    for (const [written, id, other] of [
      [first, 'l1', 'l2'],
      [second, 'l2', 'l1'],
    ] as const) {
      const { xml, warnings } = save(XML, TEXT.replace('note --- ?\nnote --- ?', written), TEXT);
      expect(warnings).toEqual([]);
      expect(edgesOf(xml)).toEqual(['l1', 'l2', 'l3', 'l4']);
      expect(cellOf(xml, id).ref('target')).toBe('idle');
      expect(cellOf(xml, id).style).toBe(STYLE);
      expect(rawOf(xml, other)).toBe(rawOf(XML, other));
    }
    // 両端を一度につないでも、つなぐのと一緒にラベルを変えても、同じ線を使う
    const both = save(XML, TEXT.replace('? -> ?', 'note -> idle'), TEXT).xml;
    expect(cellOf(both, 'l4').ref('source')).toBe('note');
    expect(cellOf(both, 'l4').ref('target')).toBe('idle');
    const relabeled = save(XML, TEXT.replace('? -> idle : 注文', 'note -> idle : 受付'), TEXT).xml;
    expect(cellOf(relabeled, 'l3')).toMatchObject({ label: '受付' });
    expect(cellOf(relabeled, 'l3').ref('source')).toBe('note');
  });

  // @verifies SPEC-PAT-044
  it('UT-LSE-05 ラベルや矢印を変えても、つながっていない端の位置は変わらない', () => {
    const next = TEXT.replace('? -> idle : 注文', '? --> idle : 受付').replace('? -> ?', '? <-> ?');
    const { xml } = save(XML, next, TEXT);
    expect(extract(xml).text).toBe(next);
    expect(cellOf(xml, 'l3').terminal('source')).toEqual({ x: 500, y: 30 });
    expect(cellOf(xml, 'l4').terminal('source')).toEqual({ x: 0, y: 500 });
    expect(cellOf(xml, 'l4').terminal('target')).toEqual({ x: 90, y: 510 });
  });

  // @verifies SPEC-PAT-045
  it('UT-LSE-06 id を ? に書き換えると、端は今見えているところで外れる', () => {
    const style = `${STYLE}exitX=1;exitY=0.5;entryX=0;entryY=0.5;`;
    const group = box('g', 'G', [100, 50, 900, 400], 'swimlane;html=1;');
    const inside = loose('e', 'a', 'b', 'L', style).replace('parent="1"', 'parent="g"');
    const boxes = [box('a', 'A', [20, 100], '', 'g'), box('b', 'B', [500, 100], '', 'g')];
    const source = wrap([group, ...boxes, inside].join('\n'));
    const text = extract(source).text;
    const { xml } = save(source, text.replace('a --- b', 'a --- ?'), text);
    const edge = cellOf(xml, 'e');
    expect(edge.ref('target')).toBeNull();
    // 線はグループの中にあるので、グループの左上から測る
    expect(edge.terminal('target')).toEqual({ x: 500, y: 130 });
    expect(edge.style).toBe(`${STYLE}exitX=1;exitY=0.5;`);
    expect(edge.label).toBe('L');
    // もう片方も外せる。つなぎ直すと、元の図形につながる
    const [one, none] = ['a --- ?', '? --- ?'].map((e) => text.replace('a --- b', e)) as [
      string,
      string,
    ];
    const free = save(xml, none, one).xml;
    expect(cellOf(free, 'e').terminal('source')).toEqual({ x: 140, y: 130 });
    expect(cellOf(free, 'e').terminal('target')).toEqual({ x: 500, y: 130 });
    const back = save(free, text, none).xml;
    expect(extract(back).text).toBe(text);
    // 相手の図形を消しても、? にした線は残る
    const alone = save(source, text.replace('a --- b', 'a --- ?').replace('  b [B]\n', ''), text);
    expect(edgesOf(alone.xml)).toEqual(['e']);
  });

  // @verifies SPEC-PAT-045
  it('UT-LSE-07 ? の行を足すと、ほかの図形に重ならないところに線を作る', () => {
    const lines = `${'a -> ?\n'.repeat(3)}? -> a\n? -> ?\n? -> ?\n`;
    const text = `a [A]\nb [B]\na -> b\n${lines}`;
    for (const source of [
      '',
      wrap([box('a', 'A', [200, 200]), box('b', 'B', [340, 200])].join('\n')),
    ]) {
      const { xml, warnings } = save(source, text, source && 'a [A]\nb [B]\n');
      expect(warnings).toEqual([]);
      const file = DrawioFile.parse(xml);
      const added = [...file.cells.values()].filter(
        (c) => c.isEdge && !(c.ref('source') && c.ref('target')),
      );
      expect(added).toHaveLength(6);
      const ends = added.flatMap((c) => c.terminal('target') ?? c.terminal('source') ?? []);
      expect(new Set(ends.map((p) => `${p.x},${p.y}`)).size).toBe(6);
      const b = file.absolute(file.cells.get('b') as Cell);
      for (const { x, y } of ends) {
        expect(
          hits(
            [
              { x: x - 1, y },
              { x: x + 1, y },
            ],
            b,
          ),
        ).toBe(false);
      }
      // 足した後は、もう何も変えない
      expect(save(xml, text, text)).toMatchObject({ xml, changed: false });
    }
  });

  // @verifies SPEC-PUL-018
  it('UT-LSE-08 図で端をつなぐと ? が id に変わり、外すと ? に変わる', () => {
    const joined = XML.replace('source="note" edge="1"', 'source="note" target="idle" edge="1"');
    const r = pulled(joined);
    expect(r).toMatchObject({
      text: TEXT.replace('note --- ?', 'note --- idle'),
      conflicts: [],
    });
    expect(pulled(XML, r.text)).toMatchObject({ text: TEXT, conflicts: [] });
    // 図形を消して線だけが残っても、その図形の行は消える
    const bare = wrap([SHAPES[0], loose('e', 'note', [600, 30])].join('\n'));
    expect(pulled(bare, `${NODES}note --- idle\n`)).toMatchObject({
      text: 'note [Note]\n\nnote --- ?\n',
      conflicts: [],
    });
    // 図で足した線は行が増え、消した線は行が消える
    const less = XML.replace(`${rawOf(XML, 'l4')}`, '');
    expect(pulled(less).text).toBe(TEXT.replace('? -> ?\n', ''));
    expect(pulled(XML, TEXT.replace('? -> ?\n', '')).text).toBe(TEXT);
  });

  // @verifies SPEC-PAT-044 SPEC-PUL-018
  it('UT-LSE-09 前の版で作ったテキストを保存しても、書かれていない線は消えず、行が増える', () => {
    const bare = NODES.trimEnd();
    expect(save(XML, bare, bare)).toMatchObject({ xml: XML, changed: false });
    expect(save(XML, bare).xml).toBe(XML);
    // 保存すると、先に図を取り込む
    const r = pulled(XML, `${bare}\n`);
    expect(r).toMatchObject({ text: TEXT, conflicts: [] });
    expect(save(r.xml, r.text, r.base).xml).toBe(XML);
    // 同じ線を手で書き足していても、増えない
    expect(save(XML, `${NODES}note --- ?\n`, NODES).xml).toBe(XML);
    // 線があると知らずにページを消しても、線のあるページは残る
    const page = (name: string, xml: string) =>
      `${/<mxGraphModel[\s\S]*<\/mxGraphModel>/.exec(xml)?.[0]}`.replace(
        /^[\s\S]*$/,
        (model) => `<diagram name="${name}" id="${name}">${model}</diagram>`,
      );
    const book = `<mxfile>${page('P', wrap(box('a', 'A')))}${page('Q', XML)}</mxfile>`;
    const old = `=== P\na [A]\n\n=== Q\n${NODES}`;
    const kept = pullBook(book, '=== P\na [A]\n', old);
    expect(kept.text).toContain('? -> idle : 注文');
    expect(kept.conflicts).toHaveLength(1);
  });

  // @verifies SPEC-VSC-015 SPEC-VSC-012 SPEC-VSC-025 SPEC-VSC-017
  it('UT-LSE-10 ? は id として扱わない。? の上でも候補が出て、行から図の線が分かる', () => {
    expect(mentions(TEXT).map((m) => m.id)).not.toContain('?');
    expect(mentionsAt(TEXT, 3, 9)).toEqual([]);
    for (const column of [9, 10]) {
      expect(completeId(TEXT, 3, column)).toMatchObject({ start: 9, end: 10 });
    }
    expect(completeId(TEXT, 5, 1)).toMatchObject({ start: 0, end: 1 });
    expect(completeId('a [A]\n? -> ', 1, 5)).toMatchObject({ start: 5, end: 5 });
    const links = findLinks(XML, TEXT).filter((l) => l.line >= 3);
    expect(links.map((l) => l.shown)).toEqual([['l1'], ['l2'], ['l3'], ['l4']]);
    const requirement = 'R [Name] @requirement {\n  id: 1\n  text: T\n}\n? -satisfy-> R\n';
    expect(traceRequirements(requirement)).toMatchObject([{ satisfy: [] }]);
  });
});
