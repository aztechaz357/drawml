import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { hashOf } from '../core/history';

type Env = Record<string, string | undefined>;

/** 記憶を置くフォルダ。DRAWML_STATE_DIR で変えられる。 */
export function stateDir(env: Env = process.env, platform = process.platform): string {
  if (env.DRAWML_STATE_DIR) return resolve(env.DRAWML_STATE_DIR);
  if (platform === 'win32') {
    return join(env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'drawml');
  }
  if (platform === 'darwin') return join(homedir(), 'Library', 'Application Support', 'drawml');
  return join(env.XDG_STATE_HOME ?? join(homedir(), '.local', 'state'), 'drawml');
}

/**
 * 前回そろえたときのテキストを、ファイルごとに覚える。
 *
 * どちらの編集で違いが生まれたかを見分けるため。図やテキストの隣にファイルを増やさないように、
 * 利用者のフォルダに置く。
 */
// @trace SPEC-CLI-004
export class Memory {
  constructor(private readonly dir = stateDir()) {}

  get(file: string): string | undefined {
    try {
      const { text } = JSON.parse(readFileSync(this.place(file), 'utf8'));
      return typeof text === 'string' ? text : undefined;
    } catch {
      // まだないか、壊れている。知らないものとして扱えば、図からは何も消えない
      return undefined;
    }
  }

  set(file: string, text: string): void {
    if (this.get(file) === text) return;
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.place(file), JSON.stringify({ file: realPath(file), text }), {
      mode: 0o600,
    });
  }

  private place(file: string): string {
    return join(this.dir, `${hashOf(realPath(file)).slice(0, 32)}.json`);
  }
}

/** 大文字と小文字の違いやリンクを、実際の場所にそろえる。 */
function realPath(file: string): string {
  try {
    return realpathSync.native(file);
  } catch {
    return resolve(file);
  }
}
