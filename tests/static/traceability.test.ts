import { describe, expect, it } from 'vitest';
import { readGroups, readTests, readTraces, type Text } from '../../scripts/trace';

const JAPANESE = /[\u3040-\u30ff\u4e00-\u9fff]/;

describe('要求仕様のトレース', () => {
  const requirements = readGroups().flatMap((g) => g.requirements);
  const specs = requirements.flatMap((r) => r.specs);
  const defined = specs.map((s) => s.id);
  const tests = readTests();
  const verified = new Set(tests.flatMap((t) => t.specs));
  const traced = new Set(readTraces().flatMap((t) => t.specs));

  // @verifies SPEC-DEV-002
  it('SA-02 仕様の id が重複していない', () => {
    expect(new Set(defined).size).toBe(defined.length);
    expect(defined.length).toBeGreaterThan(40);
  });

  // @verifies SPEC-DEV-002
  it('SA-03 すべての仕様に、検証するテストがある', () => {
    expect(defined.filter((id) => !verified.has(id))).toEqual([]);
  });

  // @verifies SPEC-DEV-002
  it('SA-04 タグが、存在する仕様を指している', () => {
    expect([...verified, ...traced].filter((id) => !defined.includes(id))).toEqual([]);
  });

  // @verifies SPEC-DEV-003
  it('SA-10 仕様とテストの名前に、英語と日本語がある', () => {
    const check = (id: string, text: Text) => {
      expect(text.ja, id).toMatch(JAPANESE);
      expect(text.en, id).toMatch(/\w/);
      expect(text.en, id).not.toMatch(JAPANESE);
    };
    for (const g of readGroups()) check(g.id, g.title);
    for (const r of requirements) check(r.id, r.text);
    for (const r of requirements) check(r.id, r.reason);
    for (const s of specs) check(s.id, s.text);
    for (const t of tests) check(t.id, t.title);
  });

  // @verifies SPEC-DEV-002
  it('SA-11 すべての仕様に実装があり、すべてのテストに仕様がある', () => {
    const missing = specs.filter((s) => !s.isConstraint && !traced.has(s.id));
    expect(missing.map((s) => s.id)).toEqual([]);
    expect(tests.filter((t) => t.specs.length === 0).map((t) => t.id)).toEqual([]);
    expect(new Set(tests.map((t) => t.id)).size).toBe(tests.length);
  });
});
