import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { hashOf } from '../core/history';

const UNDO = '.undo.json';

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
    this.write(file, '.json', { text });
  }

  /** 図を書き換える前の中身を、最後の 1 回だけ覚える。 */
  // @trace SPEC-CLI-013
  keep(diagram: string, source: string, after: string): void {
    this.write(diagram, UNDO, { source, after: hashOf(after) });
  }

  /** keep で覚えたもの。isFor は、書き換えた後のままかを見る。 */
  before(diagram: string): { source: string; isFor(now: string): boolean } | undefined {
    try {
      const { source, after } = JSON.parse(readFileSync(this.place(diagram, UNDO), 'utf8'));
      if (typeof source !== 'string') return undefined;
      return { source, isFor: (now) => hashOf(now) === after };
    } catch {
      return undefined;
    }
  }

  forget(diagram: string): void {
    rmSync(this.place(diagram, UNDO), { force: true });
  }

  private write(file: string, kind: string, content: object): void {
    mkdirSync(this.dir, { recursive: true });
    const text = JSON.stringify({ file: realPath(file), ...content });
    writeFileSync(this.place(file, kind), text, { mode: 0o600 });
  }

  private place(file: string, kind = '.json'): string {
    return join(this.dir, hashOf(realPath(file)).slice(0, 32) + kind);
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
