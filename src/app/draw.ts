import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { promisify } from 'node:util';
import { t } from '../core/messages';
import type { Picture } from '../core/picture';

type Env = Record<string, string | undefined>;
type Exists = (path: string) => boolean;

const TIMEOUT = 60_000;

/**
 * パソコンに入っている Draw.io のアプリ。なければ例外。
 * chosen は人が指定した場所。間違っていれば、ほかを探さずに知らせる。
 */
// @trace SPEC-PIC-004
export function findApp(
  chosen?: string,
  env: Env = process.env,
  platform: string = process.platform,
  exists: Exists = existsSync,
): string {
  if (chosen) {
    if (exists(chosen)) return chosen;
    throw new Error(t().noAppAt(chosen));
  }
  const found = places(env, platform).find(exists);
  if (!found) throw new Error(t().needApp);
  return found;
}

function places(env: Env, platform: string): string[] {
  if (platform === 'win32') {
    const roots = [env.ProgramFiles, env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs')];
    return roots.flatMap((root) => (root ? [join(root, 'draw.io', 'draw.io.exe')] : []));
  }
  if (platform === 'darwin') {
    const app = 'Applications/draw.io.app/Contents/MacOS/draw.io';
    return [`/${app}`, join(homedir(), app)];
  }
  const folders = (env.PATH ?? '').split(delimiter).filter((p) => p !== '');
  return [...folders, '/opt/drawio', '/snap/bin'].flatMap((p) => [
    join(p, 'drawio'),
    join(p, 'draw.io'),
  ]);
}

/** 一時フォルダに図を置き、アプリに渡すものと、描けた絵の読み方を返す。 */
function prepare(picture: Picture, raw: string, xml: string) {
  const dir = mkdtempSync(join(tmpdir(), 'drawml-draw-'));
  const [source, out] = [join(dir, 'in.drawio'), join(dir, `out.${picture.format}`)];
  writeFileSync(source, xml);
  // VS Code の中から動かすと、この印のせいで、アプリが画面のないプログラムとして動いてしまう
  const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
  return {
    args: ['-x', '-f', picture.format, ...picture.options(raw), '-o', out, source],
    options: { env, timeout: TIMEOUT, windowsHide: true, encoding: 'utf8' as const },
    finish(): string {
      if (!existsSync(out)) throw new Error('no picture');
      const made = picture.redraw(raw, readFileSync(out, picture.encoding), xml);
      // 書く前に、図のデータがそのまま読めることを確かめる
      if (picture.read(made) !== xml) throw new Error('unreadable picture');
      return made;
    },
    clean: () => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }),
  };
}

function failure(e: unknown): Error {
  const { stderr, message } = e as Error & { stderr?: string };
  const lines = (stderr || message).trim().split(/\r?\n/);
  return new Error(t().cannotDraw(lines.at(-1) ?? ''));
}

/** 図のデータを xml にし、絵を Draw.io のアプリで描き直した画像を返す。 */
// @trace SPEC-PIC-002
export async function draw(
  picture: Picture,
  raw: string,
  xml: string,
  app: string,
): Promise<string> {
  const job = prepare(picture, raw, xml);
  try {
    await promisify(execFile)(app, job.args, job.options);
    return job.finish();
  } catch (e) {
    throw failure(e);
  } finally {
    job.clean();
  }
}

/** draw と同じ。終わるまで、ほかのことをしない。 */
export function drawSync(picture: Picture, raw: string, xml: string, app: string): string {
  const job = prepare(picture, raw, xml);
  try {
    execFileSync(app, job.args, { ...job.options, stdio: 'pipe' });
    return job.finish();
  } catch (e) {
    throw failure(e);
  } finally {
    job.clean();
  }
}
