import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DrawioFile, type Point, type Rect } from '../../src/core/drawio';
import { rerouteBook } from '../../src/core/pages';
import { pathOf } from '../../src/core/path';
import { grow, hits } from '../../src/core/router';
import { drawnLines } from '../../src/core/wiring';
import { box, wrap } from '../fixtures';

const ORTHOGONAL = 'edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#FF0000;';
const arrow = (
  id: string,
  source: string,
  target: string,
  points: [number, number][] = [],
  style = ORTHOGONAL,
) =>
  `        <mxCell id="${id}" value="L" style="${style}" parent="1" source="${source}" target="${target}" edge="1">
          <mxGeometry relative="1" as="geometry">
            <Array as="points">
${points.map(([x, y]) => `              <mxPoint x="${x}" y="${y}" />`).join('\n')}
            </Array>
          </mxGeometry>
        </mxCell>`;
/** 左の a と右の b の間に、wall がある。c と d は、その下に並ぶ。 */
const SHAPES = [
  box('a', 'A', [0, 100]),
  box('b', 'B', [600, 100]),
  box('wall', 'Wall', [300, 40, 120, 180]),
  box('c', 'C', [0, 400]),
  box('d', 'D', [600, 400]),
];
const file = (...cells: string[]) => wrap([...SHAPES, ...cells].join('\n'));
const cellOf = (xml: string, id: string) =>
  new RegExp(`<mxCell id="${id}"[\\s\\S]*?</mxCell>`).exec(xml)?.[0];
const isOver = (xml: string, id: string, shape = 'wall') => {
  const f = DrawioFile.parse(xml);
  const [edge, over] = [f.cells.get(id), f.cells.get(shape)];
  if (!edge || !over) throw new Error(id);
  return hits(drawnLines(f).get(edge) ?? [], grow(f.absolute(over), -1));
};

describe('矢印の引き直し', () => {
  // @verifies SPEC-PAT-034
  it('UT-RRT-01 図形の上を通っている矢印だけを引き直し、図形・ほかの矢印・見た目は変えない', () => {
    const xml = file(arrow('over', 'a', 'b'), arrow('clear', 'c', 'd', [[200, 500]]));
    expect(isOver(xml, 'over')).toBe(true);
    const r = rerouteBook(xml);
    expect(r).toMatchObject({ moved: 1, left: 0 });
    expect(isOver(r.xml, 'over')).toBe(false);
    expect(cellOf(r.xml, 'clear')).toBe(cellOf(xml, 'clear'));
    const plain = (s: string) => s.replace(/<Array as="points">[\s\S]*?<\/Array>/g, '');
    expect(plain(r.xml)).toBe(plain(xml));
    // もう一度実行しても、何も変わらない
    expect(rerouteBook(r.xml)).toEqual({ xml: r.xml, moved: 0, left: 0 });
  });

  // @verifies SPEC-PAT-034
  it('UT-RRT-02 斜めの線と折れ点のある線を、実際に引かれるところで判定する', () => {
    // 斜めの線は、囲む四角が wall に重なっていても、通っていなければ変えない
    const near = file(arrow('e', 'c', 'b', [], 'html=1;'), box('low', 'Low', [450, 330]));
    expect(rerouteBook(near)).toEqual({ xml: near, moved: 0, left: 0 });
    const across = file(arrow('e', 'c', 'b', [], 'html=1;'), box('mid', 'Mid', [300, 240]));
    const r = rerouteBook(across);
    expect(r.moved).toBe(1);
    expect(isOver(r.xml, 'e', 'mid')).toBe(false);
    // 前は避けていた折れ点が、今は図形の上にある
    const stale = file(arrow('e', 'c', 'd', [[360, 200]]));
    expect(isOver(rerouteBook(stale).xml, 'e')).toBe(false);
    // 端の図形の中を通り抜ける線も引き直す
    const through = file(
      arrow('e', 'c', 'd', [
        [-60, 430],
        [-60, 470],
        [60, 470],
        [60, 350],
      ]),
    );
    expect(rerouteBook(through).moved).toBe(1);
  });

  // @verifies SPEC-PAT-034
  it('UT-RRT-03 避けられない線と、曲線などは元のまま残して数え、鍵をかけた線には触らない', () => {
    const cage = [
      box('n', 'N', [-60, 50, 260, 20]),
      box('s', 'S', [-60, 190, 260, 20]),
      box('w', 'W', [-60, 60, 30, 140]),
      box('e', 'E', [160, 60, 30, 140]),
    ];
    const caged = file(...cage, arrow('x', 'a', 'b', [[250, 130]]));
    expect(rerouteBook(caged)).toEqual({ xml: caged, moved: 0, left: 1 });
    for (const style of ['curved=1;', 'edgeStyle=entityRelationEdgeStyle;']) {
      const xml = file(arrow('x', 'a', 'b', [], style));
      expect(rerouteBook(xml), style).toEqual({ xml, moved: 0, left: 1 });
    }
    const locked = file(arrow('x', 'a', 'b', [], `${ORTHOGONAL}locked=1;`));
    const hidden = file(arrow('x', 'a', 'b')).replace('id="x"', 'id="x" visible="0"');
    for (const xml of [locked, hidden, file(), '']) {
      expect(rerouteBook(xml)).toEqual({ xml, moved: 0, left: 0 });
    }
  });

  // @verifies SPEC-PAT-034 SPEC-PAT-028
  it('UT-RRT-04 図形の上を通る矢印のあるページだけを変える', () => {
    const page = (xml: string, name: string) =>
      xml.slice(xml.indexOf('<diagram'), xml.indexOf('</mxfile>')).trim().replace('Page-1', name);
    const [clear, over] = [
      page(file(arrow('e', 'c', 'd')), 'A'),
      page(file(arrow('e', 'a', 'b')), 'B'),
    ];
    const r = rerouteBook(`<mxfile>${clear}${over}${over.replace('"B"', '"C"')}</mxfile>`);
    expect(r).toMatchObject({ moved: 2, left: 0 });
    expect(r.xml).toContain(clear);
    expect(r.xml).not.toContain(over);
    const bare = /<mxGraphModel[\s\S]*<\/mxGraphModel>/.exec(over)?.[0] as string;
    expect(rerouteBook(bare).xml).toMatch(/^<mxGraphModel/);
  });

  // 見積もりのもとは、Draw.io 自身が引いた線の記録
  // @verifies SPEC-PAT-034
  it('UT-RRT-05 見積もった道筋が、Draw.io が引いた線と合う', () => {
    type Numbers = [number, number, number, number];
    const cases: {
      style: string;
      source: Numbers;
      target: Numbers;
      points: [number, number][];
      line: [number, number][];
    }[] = JSON.parse(readFileSync('tests/drawio-paths.json', 'utf8'));
    const rect = ([x, y, width, height]: Numbers): Rect => ({ x, y, width, height });
    const corners = (line: Point[]) =>
      line.filter((p, i) => {
        const [a, b] = [line[i - 1], line[i + 1]];
        if (a && Math.hypot(a.x - p.x, a.y - p.y) < 1) return false;
        return !(a && b && Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) < 1);
      });
    expect(cases.length).toBeGreaterThan(100);
    for (const c of cases) {
      const points = c.points.map(([x, y]) => ({ x, y }));
      const line = corners(
        pathOf({ source: rect(c.source), target: rect(c.target), points, style: c.style }),
      );
      const where = JSON.stringify(c);
      expect(line.length, where).toBe(c.line.length);
      line.forEach((p, i) => {
        const [x, y] = c.line[i] as [number, number];
        expect(Math.hypot(p.x - x, p.y - y), where).toBeLessThan(2);
      });
    }
  });

  // Draw.io は、曲がる数が増えても、相手に近い側から回り込む
  // @verifies SPEC-PAT-034
  it('UT-RRT-06 つなぐ位置を固定した矢印を、Draw.io が回り込むところで判定する', () => {
    const style = `${ORTHOGONAL}exitX=1;exitY=0.5;entryX=0.75;entryY=1;`;
    const diagram = (wall: [number, number, number, number]) =>
      wrap(
        [
          box('s', 'S', [0, 80, 160, 50]),
          box('t', 'T', [140, 180, 140, 80]),
          box('wall', 'Wall', wall),
          arrow('e', 's', 't', [], style),
        ].join('\n'),
      );
    // t の左を回るので、左にある図形の上は通り、右にある図形の上は通らない
    const [left, right] = [diagram([100, 200, 35, 30]), diagram([285, 200, 35, 30])];
    const r = rerouteBook(left);
    expect(r).toMatchObject({ moved: 1, left: 0 });
    expect(isOver(r.xml, 'e')).toBe(false);
    expect(rerouteBook(right)).toEqual({ xml: right, moved: 0, left: 0 });
  });
});
