// 本物の VS Code を起動して拡張機能を確かめる。
// DRAWIO_EXTENSION に Draw.io 拡張機能のフォルダを渡すと、一緒に動かすテストもする。
// DRAWIO_APP に Draw.io のデスクトップアプリの場所も渡すと、絵を描き直すテストもする。
// VSCODE_PATH があればそれを使い、なければ検証用の VS Code をダウンロードする。
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runTests } from '@vscode/test-electron';

const work = mkdtempSync(join(tmpdir(), 'drawml-'));
const folder = join(work, 'ws');
const drawio = process.env.DRAWIO_EXTENSION;
// 画面を操作するための、検証用のポート
const port = process.env.CDP_PORT ?? '9336';
cpSync('examples', folder, { recursive: true });
mkdirSync('results', { recursive: true });
try {
  await runTests({
    vscodeExecutablePath: process.env.VSCODE_PATH,
    extensionDevelopmentPath: drawio ? [resolve('.'), resolve(drawio)] : resolve('.'),
    extensionTestsPath: resolve('tests/vscode/suite.cjs'),
    extensionTestsEnv: { RESULTS: resolve('results/vscode.json'), CDP_PORT: port },
    launchArgs: [
      folder,
      '--disable-extensions',
      '--disable-workspace-trust',
      `--user-data-dir=${join(work, 'user')}`,
      `--extensions-dir=${join(work, 'ext')}`,
      `--remote-debugging-port=${port}`,
    ],
  });
} finally {
  // Windows では、終わった VS Code がしばらくファイルを離さないことがある。合否には関係しない
  try {
    rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  } catch (e) {
    console.warn(`一時フォルダを消せませんでした: ${work}（${e.code}）`);
  }
}
