import { existsSync, type FSWatcher, readdirSync, statSync, watch } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { DIAGRAM, TEXT } from '../core/files';
import { t } from '../core/messages';
import { read } from './figure';
import type { Memory } from './memory';
import { diagramOf, type Outcome, rememberFile, syncFile, textOf } from './sync';

const SKIPPED = /(^|[\\/])(node_modules|\.git)([\\/]|$)/;
/** 部品のフォルダや、その中のファイルか。 */
export const isSkipped = (path: string) => SKIPPED.test(path);

/** 保存が続くときに、まとめるための待ち時間（ミリ秒）。 */
const PAUSE = 100;

interface Report {
  done(file: string, outcome: Outcome): void;
  failed(file: string, error: Error): void;
}

type Pair = Record<'text' | 'diagram', string | undefined>;

const readPair = (text: string): Pair => ({ text: read(text), diagram: read(diagramOf(text)) });
const isSame = (a: Pair, b: Pair) => a.text === b.text && a.diagram === b.diagram;

/** ファイルかフォルダを見張り、どちらかが保存されるたびにそろえる。 */
// @trace SPEC-CLI-005
export class Watcher {
  private readonly watchers: FSWatcher[] = [];
  private readonly timers = new Map<string, NodeJS.Timeout>();
  /** 最後に見た中身。自分の書き込みと、中身の変わらない保存を見分ける。 */
  private readonly last = new Map<string, Pair>();

  constructor(
    paths: string[],
    private readonly memory: Memory,
    private readonly report: Report,
    private readonly makeRoom = true,
  ) {
    for (const path of paths) if (!existsSync(path)) throw new Error(t().notFound(path));
    for (const path of paths) {
      const isFolder = statSync(path).isDirectory();
      if (!isFolder && !TEXT.test(path) && !DIAGRAM.test(path)) throw new Error(t().needText(path));
      const only = isFolder ? undefined : resolve(textOf(path));
      const folder = isFolder ? path : dirname(path);
      for (const text of only ? [only] : textsIn(folder)) this.start(text);
      const watcher = watch(folder, { recursive: isFolder }, (_, name) => {
        if (name === null || isSkipped(name)) return;
        if (!TEXT.test(name) && !DIAGRAM.test(name)) return;
        const text = textOf(join(folder, name));
        if (!only || resolve(text) === only) this.wait(only ? textOf(path) : text);
      });
      watcher.on('error', (e) => report.failed(path, e));
      this.watchers.push(watcher);
    }
  }

  close(): void {
    for (const w of this.watchers) w.close();
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }

  private start(text: string): void {
    try {
      this.last.set(resolve(text), readPair(text));
      rememberFile(text, this.memory);
    } catch {
      // 壊れた図は、保存されたときに知らせる
    }
  }

  private wait(text: string, seen?: Pair): void {
    clearTimeout(this.timers.get(text));
    const next = () => {
      this.timers.delete(text);
      try {
        this.check(text, seen);
      } catch (e) {
        this.last.set(resolve(text), readPair(text));
        this.report.failed(text, e as Error);
      }
    };
    this.timers.set(text, setTimeout(next, PAUSE));
  }

  private check(text: string, seen: Pair | undefined): void {
    const now = readPair(text);
    const before = this.last.get(resolve(text));
    if (before && isSame(now, before)) return;
    // 書いている途中の中身を使わないように、2 回続けて同じになるまで待つ
    if (!seen || !isSame(now, seen)) {
      this.wait(text, now);
      return;
    }
    // 空のファイルは、これから書くところ。中身を消したとみなすと、図がすべて消えてしまう
    if (!now.text || now.diagram === '') return;
    const saved = now.text !== before?.text ? 'text' : 'diagram';
    // 図だけを消したときは、作り直さない。次にテキストを保存したときに作る
    const isGone = saved === 'diagram' && now.diagram === undefined;
    const outcome = isGone
      ? undefined
      : syncFile(text, this.memory, { saved, makeRoom: this.makeRoom });
    this.last.set(resolve(text), readPair(text));
    if (outcome) this.report.done(text, outcome);
  }
}

/** フォルダの中の、すべての .drawml。部品のフォルダは除く。 */
export function textsIn(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return isSkipped(entry.name) ? [] : textsIn(path);
    return TEXT.test(entry.name) ? [path] : [];
  });
}
