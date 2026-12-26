import { describe, expect, it } from 'vitest';
import { DrawioFile, type Rect } from '../../src/core/drawio';
import { extract } from '../../src/core/extract';
import { format } from '../../src/core/formatter';
import { footprint } from '../../src/core/layout';
import { pageAt, pageNames, patchBook, rearrangeBook } from '../../src/core/pages';
import { grow, hits } from '../../src/core/router';
import { crossingEdges, drawnLines } from '../../src/core/wiring';
import { box, line, SWIMLANE, wrap } from '../fixtures';
import { mutate, random } from '../random';

const at = (xml: string, id: string): Rect => {
  const file = DrawioFile.parse(xml);
  const cell = file.cells.get(id);
  if (!cell) throw new Error(id);
  return file.absolute(cell);
};
const styleOf = (xml: string, id: string) => DrawioFile.parse(xml).cells.get(id)?.style;
const arranged = (xml: string) => {
  const result = rearrangeBook(xml, 0);
  // 位置はテキストに出ないので、テキストは変わらない。もう一度並べても変わらない
  expect(extract(result).text).toBe(extract(xml).text);
  expect(rearrangeBook(result, 0)).toBe(result);
  return result;
};
/** 部品と線の上のラベルを除く図形を、ばらばらに動かす。 */
function scatter(xml: string, seed: number): string {
  const rnd = random(seed);
  const slots = new Set<number>();
  const slot = (): number => {
    const at = rnd(1000);
    if (slots.has(at)) return slot();
    slots.add(at);
    return at;
  };
  const file = DrawioFile.parse(xml);
  const cards = new Set(
    [...extract(xml).text.matchAll(/^\s*(\S+) .*@(?:class|table|requirement)/gm)].map((m) => m[1]),
  );
  for (const cell of file.cells.values()) {
    const parent = cell.ref('parent') ?? '';
    if (!cell.isVertex || cell.isRelative || file.isOnEdge(cell) || cards.has(parent)) continue;
    cell.rect = { ...cell.rect, x: slot() * 40, y: rnd(900) };
  }
  return file.serialize();
}
const boxesOf = (xml: string) => {
  const file = DrawioFile.parse(xml);
  return new Map(
    [...file.cells.values()]
      .filter((c) => c.isVertex && !c.isRelative)
      .map((c) => [c.id, c.rect] as const),
  );
};

const TEXT = `client [Client]
backend [Backend] {
  api [API]
  db [(DB)] @cylinder
  order [Order] @class {
    + id
    --
    + pay()
  }
}
note [Note]
client -> api : HTTPS
api -> db
api <-> order : uses
note --> client
`;

describe('図全体の並べ直し', () => {
  // @verifies SPEC-PAT-040
  it('UT-ARR-01 新しく作った図は変えず、ばらばらにした図は、作ったときの並びに戻す', () => {
    const made = patchBook('', TEXT).xml;
    expect(rearrangeBook(made, 0)).toBe(made);
    const messy = scatter(made, 1);
    expect(messy).not.toBe(made);
    expect(boxesOf(arranged(messy))).toEqual(boxesOf(made));
  });

  // @verifies SPEC-PAT-040
  it('UT-ARR-02 大きさ・色・ラベルと矢印の見た目を変えず、矢印は図形を避ける', () => {
    const RED = 'edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#FF0000;dashed=1;';
    const xml = wrap(
      [
        box('c', 'C', [0, 0, 200, 90], 'rounded=1;html=1;fillColor=bisque;'),
        box('a', 'A', [500, 300]),
        box('b', 'B', [520, 320, 77, 44]),
        line('ab', 'a', 'b', '1', RED),
        line('bc', 'b', 'c', '2', RED),
        line('ac', 'a', 'c', '3', `${RED}exitX=0;exitY=0.5;exitDx=0;exitDy=0;`),
      ].join('\n'),
    );
    const r = arranged(xml);
    expect(at(r, 'c')).toMatchObject({ width: 200, height: 90 });
    expect(at(r, 'b')).toMatchObject({ width: 77, height: 44 });
    expect(at(r, 'a').x).toBeLessThan(at(r, 'b').x);
    expect(at(r, 'b').x).toBeLessThan(at(r, 'c').x);
    expect(styleOf(r, 'c')).toBe(styleOf(xml, 'c'));
    // 前の並びに合わせた、つなぐ位置の固定だけを外す
    for (const id of ['ab', 'bc', 'ac']) expect(styleOf(r, id)).toBe(RED);
    const file = DrawioFile.parse(r);
    expect(crossingEdges(file)).toEqual(new Set());
    const long = drawnLines(file).get(file.cells.get('ac') as never) ?? [];
    expect(hits(long, grow(at(r, 'b'), 0))).toBe(false);
  });

  // @verifies SPEC-PAT-040
  it('UT-ARR-03 グループは中身から並べ、中身に合わせた大きさにする', () => {
    const xml = wrap(
      [
        box('g', 'G', [300, 300, 900, 900], SWIMLANE),
        box('x', 'X', [700, 700], undefined, 'g'),
        box('y', 'Y', [10, 40], undefined, 'g'),
        box('out', 'Out', [310, 310]),
        line('xy', 'x', 'y'),
        line('yo', 'y', 'out'),
      ].join('\n'),
    );
    const r = arranged(xml);
    const [g, x, y, out] = ['g', 'x', 'y', 'out'].map((id) => at(r, id)) as Rect[];
    expect(g).toEqual({ x: 40, y: 40, width: 400, height: 150 });
    expect(x).toMatchObject({ x: 70, y: 100 });
    expect(y).toMatchObject({ x: 290, y: 100 });
    expect(out?.x).toBe(540);
  });

  // @verifies SPEC-PAT-040
  it('UT-ARR-04 鍵をかけた図形と隠した図形は動かさず、重ならないところに並べる', () => {
    const xml = wrap(
      [
        box('fixed', 'Fixed', [40, 40, 300, 100], 'html=1;locked=1;'),
        box('on', 'On', [60, 60, 50, 20]),
        box('a', 'A', [500, 500]),
        box('b', 'B', [100, 700]),
        box('gone', 'Gone', [77, 88]).replace('vertex="1"', 'vertex="1" visible="0"'),
      ].join('\n'),
    );
    const r = arranged(xml);
    for (const id of ['fixed', 'on', 'gone']) expect(at(r, id)).toEqual(at(xml, id));
    expect(at(r, 'a').y).toBe(180);
    expect(at(r, 'b').y).toBe(180);
    const all = wrap(box('a', 'A', [500, 500], 'html=1;locked=1;'));
    expect(rearrangeBook(all, 0)).toBe(all);
  });

  // @verifies SPEC-PAT-040
  it('UT-ARR-05 図形に載せた図形と、まとめた図形の中身は、並びを保つ', () => {
    const inside = line('in', 'p', 'q').replace('x="300" y="200"', 'x="720" y="480"');
    const xml = wrap(
      [
        box('back', '', [600, 400, 400, 200], 'fillColor=gainsboro;html=1;'),
        box('p', 'P', [620, 420]),
        box('q', 'Q', [820, 500]),
        box('set', '', [100, 900, 200, 100], 'group'),
        box('s', 'S', [5, 5, 50, 20], undefined, 'set'),
        box('t', 'T', [90, 60, 50, 20], undefined, 'set'),
        inside,
      ].join('\n'),
    );
    const r = arranged(xml);
    const gap = (file: string, a: string, b: string) => {
      const [p, q] = [at(file, a), at(file, b)];
      return [q.x - p.x, q.y - p.y];
    };
    expect(at(r, 'back')).not.toEqual(at(xml, 'back'));
    for (const [a, b] of [
      ['back', 'p'],
      ['back', 'q'],
      ['set', 's'],
      ['set', 't'],
    ] as const) {
      expect(gap(r, a, b)).toEqual(gap(xml, a, b));
    }
    expect(at(r, 'set')).toMatchObject({ width: 200, height: 100 });
    // 中の矢印の折れ点も、一緒に動く
    const bend = (file: string) => DrawioFile.parse(file).cells.get('in')?.points[0];
    const [from, to] = [at(xml, 'p'), at(r, 'p')];
    expect(bend(r)).toEqual({ x: 720 + to.x - from.x, y: 480 + to.y - from.y });
  });

  // @verifies SPEC-PAT-040
  it('UT-ARR-10 グループ・クラス・矢印でつながった図形に重なっているだけなら、離して並べる', () => {
    const xml = wrap(
      [
        box('big', 'Big', [0, 0, 400, 300]),
        box('small', 'Small', [100, 100]),
        line('e', 'big', 'small'),
      ].join('\n'),
    );
    expect(at(arranged(xml), 'small').x).toBe(540);
  });

  // @verifies SPEC-PAT-040
  it('UT-ARR-06 接続の丸を 2 つの図形の間に置き直す', () => {
    const made = patchBook('', 'a [A]\nb [B]\nc [C]\na -(o- b : IF\nb -(o- c\n').xml;
    const r = arranged(scatter(made, 3));
    const balls = [...boxesOf(r)].filter(([id]) => id.startsWith('interface'));
    expect(balls).toHaveLength(2);
    const [a, b, c] = ['a', 'b', 'c'].map((id) => at(r, id).x) as [number, number, number];
    const xs = balls.map(([, rect]) => rect.x).sort((p, q) => p - q) as [number, number];
    expect(a + 120).toBeLessThan(xs[0]);
    expect(xs[0]).toBeLessThan(b);
    expect(b + 120).toBeLessThan(xs[1]);
    expect(xs[1]).toBeLessThan(c);
    expect(crossingEdges(DrawioFile.parse(r))).toEqual(new Set());
  });

  // @verifies SPEC-PAT-040
  it('UT-ARR-07 選んだページだけを並べ直し、ほかのページは 1 文字も変えない', () => {
    const page = (name: string) =>
      wrap([box('a', 'A', [300, 10]), box('b', 'B', [310, 20])].join('\n'))
        .replace(/<\/?mxfile[^>]*>/g, '')
        .replace('Page-1', name)
        .trim();
    const [one, two] = [page('One'), page('Two')];
    const xml = `<mxfile>\n  ${one}\n  ${two}\n</mxfile>\n`;
    const r = rearrangeBook(xml, 1);
    expect(r).toContain(one);
    expect(r).not.toContain(two);
    expect(r).toContain('name="Two"');
    expect(rearrangeBook(xml, 9)).toBe(xml);
    expect(pageNames(xml)).toEqual(['One', 'Two']);
  });

  // @verifies SPEC-VSC-023
  it('UT-ARR-08 テキストの行から、図のページを決める', () => {
    const text = '# memo\n=== Two\nb [B]\n\n=== One\na [A]\n=== New\nn [N]\n';
    const xml = patchBook('', '=== One\na [A]\n=== Two\nb [B]\n').xml;
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((n) => pageAt(xml, text, n))).toEqual([
      undefined,
      1,
      1,
      1,
      0,
      0,
      undefined,
      undefined,
    ]);
    expect(pageAt(patchBook('', 'a [A]\n').xml, 'a [A]\n', 0)).toBe(0);
  });

  // @verifies SPEC-PAT-040
  it('UT-ARR-09 いろいろな図で、図形が重ならず、テキストが変わらない', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rnd = random(seed);
      let n = 0;
      let diagram = { nodes: [], edges: [] } as Parameters<typeof mutate>[0];
      let xml = '';
      for (let i = 0; i < 5; i++) diagram = mutate(diagram, rnd, () => ++n);
      xml = patchBook('', format(diagram)).xml;
      const r = arranged(scatter(xml, seed));
      const file = DrawioFile.parse(r);
      const cells = [...file.cells.values()].filter(
        (c) => c.isVertex && !c.isRelative && !c.id.startsWith('interface'),
      );
      for (const a of cells) {
        for (const b of cells) {
          if (a.id >= b.id || a.ref('parent') !== b.ref('parent')) continue;
          const [p, q] = [footprint(a), footprint(b)];
          const isApart =
            p.x >= q.x + q.width ||
            q.x >= p.x + p.width ||
            p.y >= q.y + q.height ||
            q.y >= p.y + p.height;
          expect(isApart, `${seed} ${a.id} ${b.id}`).toBe(true);
        }
      }
    }
  });
});
