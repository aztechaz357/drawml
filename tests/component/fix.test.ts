import { describe, expect, it } from 'vitest';
import { checkBook } from '../../src/core/pages';

/** 候補のある書き間違いを、すべて直したテキスト。 */
function fixAll(text: string): string {
  const lines = text.split('\n');
  for (const { line, start, end, fix } of checkBook(text).reverse()) {
    if (fix === undefined) continue;
    const raw = lines[line - 1] as string;
    lines[line - 1] = raw.slice(0, start) + fix + raw.slice(end);
  }
  return lines.join('\n');
}

describe('書き間違いの直し方', () => {
  // @verifies SPEC-VSC-016
  it('UT-FIX-01 近い候補がある形と関係は、その部分だけを直せる', () => {
    for (const [wrong, right] of [
      ['  a   [@cylindr A]   @cylindr', '  a   [@cylindr A]   @cylinder'],
      ['a [A] @lambda', 'a [A] @aws.lambda'],
      ['group g [G] @pakage {\n}', 'group g [G] @package {\n}'],
      ['a [A] @aws.lamda', 'a [A] @aws.lambda'],
      ['a [A] @cylin@der', 'a [A] @cylinder'],
      ['a [A]\nb [B]\n  a   -satisfi->   b', 'a [A]\nb [B]\n  a   -satisfy->   b'],
      ['a [A]\nb [B]\na -Verfy->b', 'a [A]\nb [B]\na -verify->b'],
      ['=== P\na [A]\n\n=== Q\nb [B] @elipse', '=== P\na [A]\n\n=== Q\nb [B] @ellipse'],
      ['r [R] @requirment {\n  id: 1\n  text: T\n}', 'r [R] @requirement {\n  id: 1\n  text: T\n}'],
    ] as const) {
      expect(fixAll(wrong)).toBe(right);
      expect(checkBook(right)).toEqual([]);
    }
  });

  // @verifies SPEC-VSC-016
  it('UT-FIX-02 候補がないときと、ほかの書き間違いには、直し方を付けない', () => {
    for (const text of ['a [A] @xyzxyzxyz', 'a [A]\na -zzzzzz-> a', 'a -> b', '??', 'group g {']) {
      const errors = checkBook(text);
      expect(errors.length, text).toBeGreaterThan(0);
      expect(
        errors.filter((e) => 'fix' in e),
        text,
      ).toEqual([]);
    }
  });
});
