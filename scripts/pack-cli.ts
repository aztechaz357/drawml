// VS Code なしで使うコマンド（drawml）を、npm で入れられる 1 つのファイルにまとめる
//   node scripts/pack-cli.ts   → drawml-cli.tgz
import { execSync } from 'node:child_process';
import { copyFileSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

const OUT = 'dist/cli';

/** 配るファイルの package.json。依存するものはない。 */
// @trace SPEC-CLI-007
export function cliManifest(root: Record<string, unknown>) {
  const { version, license, repository } = root;
  return {
    name: 'drawml-cli',
    version,
    description: 'Edit Draw.io diagrams as text, without VS Code',
    license,
    repository,
    type: 'commonjs',
    bin: { drawml: 'drawml.js' },
    files: ['drawml.js'],
    engines: { node: '>=22' },
  };
}

/** out に、そのまま動くファイルと package.json を作る。 */
export async function buildCli(out: string): Promise<string> {
  await build({
    entryPoints: ['src/cli/main.ts'],
    outfile: `${out}/drawml.js`,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    banner: { js: '#!/usr/bin/env node' },
  });
  const manifest = cliManifest(JSON.parse(readFileSync('package.json', 'utf8')));
  writeFileSync(`${out}/package.json`, `${JSON.stringify(manifest, null, 2)}\n`);
  return `${manifest.name}-${manifest.version}.tgz`;
}

async function pack(): Promise<void> {
  rmSync(OUT, { recursive: true, force: true });
  const made = await buildCli(OUT);
  copyFileSync('LICENSE', `${OUT}/LICENSE`);
  execSync('npm pack --silent', { cwd: OUT, stdio: 'ignore' });
  renameSync(`${OUT}/${made}`, 'drawml-cli.tgz');
}

if (import.meta.main) await pack();
