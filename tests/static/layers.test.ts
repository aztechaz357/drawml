import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('層の依存', () => {
  // @verifies SPEC-DEV-001
  it('SA-01 core は vscode・ファイル・extension に触らない', () => {
    const files = readdirSync('src/core').filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const src = readFileSync(`src/core/${f}`, 'utf8');
      expect(src, f).not.toMatch(/from '(vscode|node:fs.*|node:path|\.\.\/.*)'/);
    }
  });

  // @verifies SPEC-CLI-007
  it('SA-20 コマンドは vscode と extension に触らない', () => {
    const files = ['src/cli', 'src/app'].flatMap((d) => readdirSync(d).map((f) => `${d}/${f}`));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/from '(vscode|.*\/extension\/.*)'/);
    }
  });
});
