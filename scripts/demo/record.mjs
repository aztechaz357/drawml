// 使い方の GIF（docs/images/demo.gif）を、本物の VS Code の画面から撮る
//   DRAWIO_EXTENSION=<hediet.vscode-drawio のフォルダ> npm run demo
// ffmpeg が要る
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runTests } from '@vscode/test-electron';

const drawio = process.env.DRAWIO_EXTENSION;
if (!drawio) throw new Error('DRAWIO_EXTENSION に Draw.io 拡張機能のフォルダを指定してください');

const work = mkdtempSync(join(tmpdir(), 'drawml-demo-'));
const [folder, user, frames] = ['ws', 'user', 'frames'].map((d) => join(work, d));
cpSync('scripts/demo/workspace', folder, { recursive: true });
mkdirSync(join(user, 'User'), { recursive: true });
mkdirSync(frames);
writeFileSync(
  join(user, 'User', 'settings.json'),
  JSON.stringify({
    'workbench.colorTheme': 'Default Light Modern',
    'workbench.startupEditor': 'none',
    'workbench.activityBar.location': 'hidden',
    'workbench.sideBar.location': 'left',
    'workbench.layoutControl.enabled': false,
    'workbench.secondarySideBar.defaultVisibility': 'hidden',
    'workbench.tips.enabled': false,
    'window.commandCenter': false,
    'window.menuBarVisibility': 'hidden',
    'breadcrumbs.enabled': false,
    'chat.disableAIFeatures': true,
    'editor.fontSize': 17,
    'editor.minimap.enabled': false,
    'editor.quickSuggestions': { other: 'off', comments: 'off', strings: 'off' },
    'editor.renderLineHighlight': 'none',
    'editor.lineNumbersMinChars': 3,
    'editor.wordWrap': 'off',
    'editor.autoIndent': 'none',
    'files.autoSave': 'off',
    'telemetry.telemetryLevel': 'off',
    'editor.occurrencesHighlight': 'off',
    'editor.selectionHighlight': false,
    'git.enabled': false,
    'hediet.vscode-drawio.theme': 'min',
  }),
);

const port = process.env.CDP_PORT ?? '9335';
await runTests({
  vscodeExecutablePath: process.env.VSCODE_PATH,
  extensionDevelopmentPath: [resolve('.'), resolve(drawio)],
  extensionTestsPath: resolve('scripts/demo/scene.cjs'),
  extensionTestsEnv: { FRAMES: frames, CDP_PORT: port },
  launchArgs: [
    folder,
    '--disable-workspace-trust',
    `--user-data-dir=${user}`,
    `--extensions-dir=${join(work, 'ext')}`,
    `--remote-debugging-port=${port}`,
  ],
});

// 撮った間隔のまま並べ、色を 1 つの表にまとめて小さくする
const times = JSON.parse(readFileSync(join(frames, 'times.json'), 'utf8'));
const list = times
  .slice(0, -1)
  .map((t, i) => `file '${i}.png'\nduration ${((times[i + 1] - t) / 1000).toFixed(3)}`);
writeFileSync(join(frames, 'list.txt'), `${list.join('\n')}\n`);
const filter =
  'fps=10,scale=1000:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle';
execFileSync(
  'ffmpeg',
  [
    '-y',
    '-v',
    'error',
    '-f',
    'concat',
    '-i',
    'list.txt',
    '-vf',
    filter,
    resolve('docs/images/demo.gif'),
  ],
  { cwd: frames, stdio: 'inherit' },
);
rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
