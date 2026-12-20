// 本物の VS Code を起動して拡張機能を確かめる。
// VSCODE_PATH があればそれを使い、なければ検証用の VS Code をダウンロードする。
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runTests } from '@vscode/test-electron';

const work = mkdtempSync(join(tmpdir(), 'drawml-'));
const folder = join(work, 'ws');
cpSync('examples', folder, { recursive: true });
try {
  await runTests({
    vscodeExecutablePath: process.env.VSCODE_PATH,
    extensionDevelopmentPath: resolve('.'),
    extensionTestsPath: resolve('tests/vscode/suite.cjs'),
    launchArgs: [
      folder,
      '--disable-extensions',
      '--disable-workspace-trust',
      `--user-data-dir=${join(work, 'user')}`,
      `--extensions-dir=${join(work, 'ext')}`,
    ],
  });
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
