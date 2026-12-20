import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ID = /SPEC-[A-Z]+-\d{3}/g;

function read(dir: string, ext: RegExp): string {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => ext.test(f))
    .map((f) => readFileSync(`${dir}/${f}`, 'utf8'))
    .join('\n');
}

describe('要求仕様のトレース', () => {
  const defined = [...read('spec/usdm', /\.yaml$/).matchAll(/- id: (SPEC-[A-Z]+-\d{3})/g)].map(
    (m) => m[1] as string,
  );
  const verified = new Set(
    [...read('tests', /\.(ts|cjs)$/).matchAll(/@verifies (.*)/g)].flatMap(
      (m) => m[1]?.match(ID) ?? [],
    ),
  );

  it('SA-02 仕様の id が重複していない', () => {
    expect(new Set(defined).size).toBe(defined.length);
  });

  it('SA-03 すべての仕様に、検証するテストがある', () => {
    expect(defined.filter((id) => !verified.has(id))).toEqual([]);
  });

  it('SA-04 テストのタグが、存在する仕様を指している', () => {
    expect([...verified].filter((id) => !defined.includes(id))).toEqual([]);
  });
});
