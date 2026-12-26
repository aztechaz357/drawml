import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { cliManifest } from '../../scripts/pack-cli';
import { readVersions, releaseNotes } from '../../scripts/release';

interface Job {
  needs?: string;
  permissions?: Record<string, string>;
  steps: { run?: string }[];
}

describe('新しい版の公開', () => {
  // @verifies SPEC-DEV-007 SPEC-DEV-008
  it('SA-17 版のタグを push すると、検査した vsix を、鍵を使わずに公開する', () => {
    const text = readFileSync('.github/workflows/release.yml', 'utf8');
    const { on, permissions, jobs } = parse(text);
    const { build, publish, release } = jobs as Record<'build' | 'publish' | 'release', Job>;
    const runs = (job: Job) => job.steps.map((s) => s.run ?? '').join('\n');
    expect(on).toEqual({ push: { tags: ['v*.*.*'] } });
    for (const step of ['check', 'typecheck', 'cov', 'test:vscode', 'package']) {
      expect(runs(build)).toContain(`npm run ${step}\n`);
    }
    expect(runs(build)).toContain('merge-base --is-ancestor');
    expect(runs(build)).toContain('node scripts/release.ts');
    expect([publish.needs, release.needs]).toEqual(['build', 'publish']);
    expect(runs(publish)).toContain(
      'vsce publish --oidc --skip-duplicate --packagePath drawml.vsix',
    );
    expect(text).not.toContain('secrets.');
    // 公開できる権限は、公開するジョブだけが持つ
    expect(permissions).toEqual({ contents: 'read' });
    expect(build.permissions).toBeUndefined();
    expect(publish.permissions).toEqual({ contents: 'read', 'id-token': 'write' });
    expect(release.permissions).toEqual({ contents: 'write' });
  });

  // @verifies SPEC-DEV-008
  it('SA-18 版がそろっていなければ公開しない', () => {
    const changelog =
      '# Changelog\n\n## 1.2.3 (2026-01-02)\n\n- New\n\n## 1.2.2 (2026-01-01)\n\n- Old\n';
    const versions = { manifest: '1.2.3', lock: ['1.2.3', '1.2.3'], changelog };
    expect(releaseNotes('v1.2.3', versions)).toBe('- New\n');
    expect(releaseNotes('v1.2.2', { ...versions, manifest: '1.2.2', lock: ['1.2.2'] })).toBe(
      '- Old\n',
    );
    expect(() => releaseNotes('v1.2.4', versions)).toThrow('package.json');
    expect(() => releaseNotes('1.2.3', versions)).toThrow('package.json');
    expect(() => releaseNotes('v1.2.3', { ...versions, lock: ['1.2.3', '1.2.2'] })).toThrow(
      'package-lock.json',
    );
    const old = changelog.replace('1.2.3', '1x2.3');
    expect(() => releaseNotes('v1.2.3', { ...versions, changelog: old })).toThrow('CHANGELOG.md');
    const empty = changelog.replace('- New\n', '');
    expect(() => releaseNotes('v1.2.3', { ...versions, changelog: empty })).toThrow('CHANGELOG.md');
  });

  // @verifies SPEC-DEV-008
  it('SA-19 今の版が、どのファイルでも同じ', () => {
    const versions = readVersions();
    expect(releaseNotes(`v${versions.manifest}`, versions)).toMatch(/\w/);
  });

  // @verifies SPEC-CLI-007
  it('SA-21 配るコマンドは、拡張機能と同じ版で、ほかに依存しない', () => {
    const root = JSON.parse(readFileSync('package.json', 'utf8'));
    const manifest = cliManifest(root);
    expect(manifest).toMatchObject({ version: root.version, bin: { drawml: 'drawml.js' } });
    expect(manifest).not.toHaveProperty('dependencies');
    const text = readFileSync('.github/workflows/release.yml', 'utf8');
    expect(text).toContain('npm run package:cli\n');
    expect(text).toContain('gh release create "$GITHUB_REF_NAME" drawml.vsix drawml-cli.tgz ');
  });
});
