import { describe, expect, it } from 'vitest';
import { completeId } from '../../src/core/complete';

const DEFINED = 'web [Web]\ngroup back [Backend] {\n  my-db [注文\\nDB] @cylinder\n}\n';
/** 最後の行の | の位置で候補を出す。 */
const at = (line: string, isSpaceTyped = false) => {
  const column = line.indexOf('|');
  const found = completeId(DEFINED + line.replace('|', ''), 4, column, isSpaceTyped);
  return found && { ...found, nodes: found.nodes.map((n) => n.id) };
};
const ALL = ['web', 'back', 'my-db'];

describe('id の入力候補', () => {
  // @verifies SPEC-VSC-012
  it('UT-CMP-01 矢印の両端とグループの中で、定義済みの id を出す', () => {
    for (const line of ['web -> |', 'web->|', 'web --- |', 'web <--> |', '|', '  |']) {
      const column = line.indexOf('|');
      expect(at(line), line).toEqual({ start: column, end: column, nodes: ALL });
    }
    expect(at('web -> my-d|')).toEqual({ start: 7, end: 11, nodes: ALL });
    expect(at('  my|')).toEqual({ start: 2, end: 4, nodes: ALL });
    expect(at('web -> | : HTTPS')?.nodes).toEqual(ALL);
    expect(at('w| -> back')).toEqual({ start: 0, end: 1, nodes: ALL });
  });

  // @verifies SPEC-VSC-012
  it('UT-CMP-02 定義・ラベル・コメント・グループの名前では出さない', () => {
    for (const line of [
      'a| [A]',
      'a [|',
      'a [A] @|',
      'a [web -> |]',
      'web -> back : |',
      'web -> back : x -> |',
      '# web -> |',
      'group |',
      'web |',
      'web -|',
      '} |',
    ]) {
      expect(at(line), line).toBeUndefined();
    }
  });

  // @verifies SPEC-VSC-012
  it('UT-CMP-03 id の途中にカーソルがあれば、id の全体を範囲にする', () => {
    expect(at('web -> my|-db : SQL')).toMatchObject({ start: 7, end: 12 });
    expect(at('w|eb->back')).toMatchObject({ start: 0, end: 3 });
  });

  // @verifies SPEC-VSC-012
  it('UT-CMP-04 行頭で空白を打っただけでは出さない', () => {
    expect(at('  |', true)).toBeUndefined();
    expect(at('web -> |', true)?.nodes).toEqual(ALL);
  });
});
