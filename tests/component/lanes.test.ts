import { describe, expect, it } from 'vitest';
import { DrawioFile } from '../../src/core/drawio';
import { parse } from '../../src/core/parser';
import { patch } from '../../src/core/patch';
import { type Line, sharedLength } from '../../src/core/router';
import { drawnLines } from '../../src/core/wiring';
import { box, line, wrap } from '../fixtures';

const save = (xml: string, next: string, base?: string) =>
  patch(xml, parse(next).diagram, base === undefined ? undefined : parse(base).diagram).xml;
const linesOf = (xml: string) => [...drawnLines(DrawioFile.parse(xml)).values()];
const pointsOf = (xml: string, id: string) => DrawioFile.parse(xml).cells.get(id)?.points;
const ARROW = 'edgeStyle=orthogonalEdgeStyle;html=1;';
const plain = (id: string, from: string, to: string, style = ARROW) =>
  line(id, from, to, '', style).replace(/<Array[\s\S]*<\/Array>/, '');
const expectApart = (lines: Line[]) => {
  lines.forEach((a, i) => {
    for (const b of lines.slice(i + 1)) expect(sharedLength(a, b)).toBeLessThanOrEqual(10);
  });
};
const TWO = 'a [A]\nb [B]\n';

describe('同じ図形どうしをつなぐ矢印', () => {
  // @verifies SPEC-PAT-038
  it('UT-LAN-01 行き来する矢印を、上下に離してまっすぐ引く', () => {
    const lines = linesOf(save('', `${TWO}a -> b : 開始\nb -> a : 中断\n`));
    expect(lines.map((l) => l.map((p) => p.y))).toEqual([
      [55, 55, 55, 55],
      [85, 85, 85, 85],
    ]);
    // 2 本目は逆向きに進む
    expect(lines[0]?.[0]?.x).toBeLessThan(lines[0]?.at(-1)?.x as number);
    expect(lines[1]?.[0]?.x).toBeGreaterThan(lines[1]?.at(-1)?.x as number);
  });

  // @verifies SPEC-PAT-038
  it('UT-LAN-02 縦に並んだ図形の間は、文字の幅が入るよう広く離す', () => {
    const xml = wrap([box('a', 'A', [0, 0]), box('b', 'B', [0, 200])].join('\n'));
    const lines = linesOf(save(xml, `${TWO}a -> b\nb -> a\n`, TWO));
    expect(lines.map((l) => l[0]?.x)).toEqual([30, 90]);
  });

  // @verifies SPEC-PAT-038
  it('UT-LAN-03 今ある矢印は動かさず、足した矢印のほうを離す', () => {
    const xml = wrap(
      [box('a', 'A', [0, 0]), box('b', 'B', [300, 0]), plain('e1', 'a', 'b')].join('\n'),
    );
    const next = save(xml, `${TWO}a -> b\nb -> a\n`, `${TWO}a -> b\n`);
    expect(pointsOf(next, 'e1')).toEqual([]);
    expect(linesOf(next)[1]?.[0]?.y).toBe(6);
    expectApart(linesOf(next));
  });

  // @verifies SPEC-PAT-038
  it('UT-LAN-04 並べる幅がないか、向かい合っていなければ、回り道をして離す', () => {
    const many = Array.from({ length: 5 }, (_, i) => `a -> b : ${i}\n`).join('');
    expectApart(linesOf(save('', TWO + many)).slice(0, 2));
    const slanted = wrap([box('a', 'A', [0, 0]), box('b', 'B', [300, 300])].join('\n'));
    expectApart(linesOf(save(slanted, `${TWO}a -> b : x\na -> b : y\n`, TWO)));
    const small = wrap([box('a', '', [0, 0, 20, 20]), box('b', '', [300, 0, 20, 20])].join('\n'));
    const tiny = 'a []\nb []\n';
    expectApart(linesOf(save(small, `${tiny}a -> b\nb -> a\n`, tiny)));
  });

  // @verifies SPEC-PAT-038
  it('UT-LAN-05 つなぐ位置が決まっている矢印は、その位置を変えずに離す', () => {
    const pinned = `${ARROW}exitX=1;exitY=0.5;entryX=0;entryY=0.5;`;
    const cells = [box('a', 'A', [0, 0]), box('b', 'B', [300, 0]), box('c', 'C', [600, 400])];
    const xml = wrap([...cells, plain('e1', 'a', 'b'), plain('e2', 'a', 'c', pinned)].join('\n'));
    const three = `${TWO}c [C]\n`;
    const next = save(xml, `${three}a -> b\na -> b : 2\n`, `${three}a -> b\na -> c : 2\n`);
    const [, moved] = linesOf(next);
    expect([moved?.[0], moved?.at(-1)]).toEqual([
      { x: 120, y: 30 },
      { x: 300, y: 30 },
    ]);
    // 間では、今ある矢印（y = 30）から離れる
    expect(moved?.some((p) => Math.abs(p.y - 30) >= 10)).toBe(true);
    expect(pointsOf(next, 'e1')).toEqual([]);
  });

  // @verifies SPEC-PAT-015
  it('UT-LAN-06 重ならない矢印には、折れ点を付けない', () => {
    const slanted = wrap([box('a', 'A', [0, 0]), box('b', 'B', [300, 300])].join('\n'));
    const next = save(slanted, `${TWO}a -> b\nb -> a\n`, TWO);
    for (const cell of DrawioFile.parse(next).cells.values()) expect(cell.points).toEqual([]);
  });
});
