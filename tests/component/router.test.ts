import { describe, expect, it } from 'vitest';
import type { Point, Rect } from '../../src/core/drawio';
import { type Line, routeLine } from '../../src/core/router';

const rect = (x: number, y: number, width = 100, height = 60): Rect => ({ x, y, width, height });
const A = rect(0, 100);
const B = rect(600, 100);

/** 線が図形の中を通る長さがあるか。 */
function hits(line: Line, r: Rect): boolean {
  return line.slice(1).some((t, i) => {
    const s = line[i] as Point;
    return (
      Math.min(s.x, t.x) < r.x + r.width &&
      Math.max(s.x, t.x) > r.x &&
      Math.min(s.y, t.y) < r.y + r.height &&
      Math.max(s.y, t.y) > r.y
    );
  });
}
const isOrthogonal = (line: Line) =>
  line.slice(1).every((t, i) => t.x === line[i]?.x || t.y === line[i]?.y);
const bends = (line: Line) => line.length - 2;

describe('図形を避ける線', () => {
  // @verifies SPEC-PAT-014
  it('UT-RTE-01 何もなければ、まっすぐ引く', () => {
    expect(routeLine(A, B, [])).toEqual([
      { x: 100, y: 130 },
      { x: 600, y: 130 },
    ]);
  });

  // @verifies SPEC-PAT-014
  it('UT-RTE-02 間の図形を避け、端の図形の中も通らない', () => {
    const wall = [rect(200, 60, 100, 200), rect(400, -100, 100, 250)];
    const line = routeLine(A, B, wall) as Line;
    expect(isOrthogonal(line)).toBe(true);
    for (const r of [...wall, A, B]) expect(hits(line, r)).toBe(false);
  });

  // @verifies SPEC-PAT-014
  it('UT-RTE-03 囲まれていて通れないときは undefined', () => {
    const cage = [
      rect(-60, 40, 220, 30),
      rect(-60, 190, 220, 30),
      rect(-60, 60, 30, 140),
      rect(130, 60, 30, 140),
    ];
    expect(routeLine(A, B, cage)).toBeUndefined();
  });

  // @verifies SPEC-PAT-014
  it('UT-RTE-04 狭いすき間しかなければ、そこを通る', () => {
    const wall = [rect(300, -2000, 40, 2118), rect(300, 142, 40, 2000)];
    const line = routeLine(A, B, wall) as Line;
    expect(bends(line)).toBe(0);
  });

  // @verifies SPEC-PAT-014
  it('UT-RTE-05 先に引いた線と重ねない', () => {
    const wall = [rect(300, 60, 60, 140)];
    const first = routeLine(A, B, wall) as Line;
    const second = routeLine(A, B, wall, { lines: [first] }) as Line;
    for (let i = 1; i < first.length; i++) {
      for (let j = 1; j < second.length; j++) {
        const [a, b, c, d] = [first[i - 1], first[i], second[j - 1], second[j]] as [
          Point,
          Point,
          Point,
          Point,
        ];
        if (a.y !== b.y || c.y !== d.y || a.y !== c.y) continue;
        const shared =
          Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x)) -
          Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x));
        expect(shared).toBeLessThanOrEqual(40);
      }
    }
  });

  // @verifies SPEC-PAT-014
  it('UT-RTE-06 図形が多くても、すぐに終わる', () => {
    const many = Array.from({ length: 200 }, (_, i) =>
      rect((i % 20) * 160, 300 + Math.floor(i / 20) * 120),
    );
    const start = Date.now();
    const line = routeLine(rect(0, 100), rect(1600, 1700), many) as Line;
    expect(Date.now() - start).toBeLessThan(1500);
    for (const r of many) expect(hits(line, r)).toBe(false);
  });

  // @verifies SPEC-PAT-014
  it('UT-RTE-07 先に引いた線が多くても、進むたびに全部を調べない', () => {
    const many = Array.from({ length: 100 }, (_, i) =>
      rect((i % 10) * 220, Math.floor(i / 10) * 160),
    );
    // かかる時間はパソコンの混み具合で変わるので、線の座標を読んだ回数を数える
    let reads = 0;
    const counted = ({ x, y }: Point): Point => ({
      get x() {
        reads++;
        return x;
      },
      y,
    });
    // 図形の間を、縦と横に走る線
    const lines = Array.from({ length: 300 }, (_, i): Line => {
      const at = (i % 9) * 220 + 110 + (i % 13) * 7;
      const from = (i % 7) * 100;
      return i % 2 === 0
        ? [
            { x: at, y: from },
            { x: at, y: from + 800 },
          ]
        : [
            { x: from, y: (at * 160) / 220 },
            { x: from + 800, y: (at * 160) / 220 },
          ];
    });
    const [source, target] = [many[0], many[99]] as [Rect, Rect];
    const others = many.slice(1, -1);
    const around = { lines: lines.map((l) => l.map(counted)) };
    const line = routeLine(source, target, others, around) as Line;
    expect(reads).toBeLessThan(10_000_000);
    for (const r of others) expect(hits(line, r)).toBe(false);
  });
});
