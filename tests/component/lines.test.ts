import { describe, expect, it } from 'vitest';
import { lineEdits } from '../../src/core/lines';

describe('行の差分', () => {
  // @verifies SPEC-PUL-001
  it.each([
    ['a\nb\nc', 'a\nX\nc', 1],
    ['a\nb\nc\nd', 'a\nc\nd\ne', 2],
    ['a\nb\nc', 'a\nb\nc', 0],
    ['', 'a\nb\n', 1],
    ['a\n', '', 1],
    ['a\nb\nc\nd\ne', 'X\nb\nc\nd\nY', 2],
  ])('UT-LIN-01 %j → %j', (from, to, count) => {
    const edits = lineEdits(from, to);
    expect(edits).toHaveLength(count);
    const lines = from.split('\n');
    for (const e of [...edits].reverse()) lines.splice(e.start, e.end - e.start, ...e.lines);
    expect(lines.join('\n')).toBe(to);
  });
});
