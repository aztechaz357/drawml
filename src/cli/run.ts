import { statSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { t } from '../core/messages';
import { Memory } from './memory';
import { checkFile, extractFile, type Outcome, syncFile, textOf } from './sync';
import { textsIn, Watcher } from './watch';

export interface Io {
  out(line: string): void;
  error(line: string): void;
  version: string;
  memory?: Memory;
  /** 中断（Ctrl+C）されたら終わる。 */
  stopped?: Promise<void>;
}

const COMMANDS = ['extract', 'apply', 'watch', 'check'];
/** ファイルを省くと、今のフォルダに働くもの。 */
const FOLDER_COMMANDS = ['watch', 'check'];

/** コマンドを 1 回実行し、終了コードを返す。0 は成功、1 は失敗、2 は使い方の間違い。 */
// @trace SPEC-CLI-006
export async function run(argv: string[], io: Io): Promise<number> {
  const misused = (message: string) => {
    io.error(`drawml: ${message}\n\n${t().usage}`);
    return 2;
  };
  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse(argv);
  } catch (e) {
    return misused((e as Error).message);
  }
  const { values, positionals } = parsed;
  const [command, ...files] = positionals;
  if (values.version) {
    io.out(io.version);
    return 0;
  }
  if (values.help) {
    io.out(t().usage);
    return 0;
  }
  if (command === undefined) {
    io.error(t().usage);
    return 2;
  }
  if (!COMMANDS.includes(command)) return misused(t().unknownCommand(command));
  if (values.force && command !== 'extract') return misused(t().wrongOption('--force', command));
  if (values['no-make-room'] && !['apply', 'watch'].includes(command)) {
    return misused(t().wrongOption('--no-make-room', command));
  }
  if (files.length === 0 && !FOLDER_COMMANDS.includes(command))
    return misused(t().noFiles(command));

  if (command === 'check') return check(io, files.length > 0 ? files : ['.']);

  const memory = io.memory ?? new Memory();
  const makeRoom = !values['no-make-room'];
  const failed = (e: unknown) => io.error(`drawml: ${(e as Error).message}`);
  if (command === 'watch') {
    const paths = files.length > 0 ? files : ['.'];
    let watcher: Watcher;
    try {
      const report = {
        done: (f: string, o: Outcome) => show(io, f, o),
        failed: (_: string, e: Error) => failed(e),
      };
      watcher = new Watcher(paths, memory, report, makeRoom);
    } catch (e) {
      failed(e);
      return 1;
    }
    io.out(t().watching(paths.join(', ')));
    await io.stopped;
    watcher.close();
    return 0;
  }
  let code = 0;
  for (const file of files) {
    // 1 つが失敗しても、残りは続ける
    try {
      const outcome =
        command === 'extract'
          ? extractFile(file, memory, values.force)
          : syncFile(file, memory, { makeRoom });
      show(io, file, outcome, t().upToDate(file));
      if (outcome.errors.length > 0) code = 1;
    } catch (e) {
      failed(e);
      code = 1;
    }
  }
  return code;
}

/** すべてを調べてから、違いのあったものがあれば 1 を返す。 */
// @trace SPEC-CLI-010
function check(io: Io, paths: string[]): number {
  let count = 0;
  let bad = 0;
  let isEmpty = false;
  for (const path of paths) {
    const isFolder = statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;
    const files = isFolder ? textsIn(path) : [path];
    // 場所の書き間違いで、何も調べずに成功したように見せない
    if (files.length === 0) {
      io.error(`drawml: ${t().noTexts(path)}`);
      isEmpty = true;
    }
    for (const file of files) {
      count++;
      try {
        const { errors, differences } = checkFile(file);
        const text = textOf(file);
        for (const e of errors) io.error(`${text}:${e.line}:${e.start + 1}: ${e.message}`);
        for (const { line, message } of differences) {
          io.error(`${text}:${line === undefined ? '' : `${line}:`} ${message}`);
        }
        if (errors.length + differences.length > 0) bad++;
      } catch (e) {
        io.error(`${file}: ${(e as Error).message}`);
        bad++;
      }
    }
  }
  if (bad > 0) io.error(`drawml: ${t().notInStep(bad, count)}`);
  else if (count > 0) io.out(t().allInStep(count));
  return bad > 0 || isEmpty ? 1 : 0;
}

const parse = (args: string[]) =>
  parseArgs({
    args,
    allowPositionals: true,
    options: {
      force: { type: 'boolean' },
      'no-make-room': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });

/** 結果は標準出力に、書き間違いと知らせは標準エラーに出す。 */
function show(io: Io, file: string, outcome: Outcome, nothing?: string): void {
  const { created, updated, notes, errors } = outcome;
  for (const e of errors) io.error(`${file}:${e.line}:${e.start + 1}: ${e.message}`);
  if (errors.length > 0) {
    io.error(`drawml: ${t().errorsNotApplied}`);
    return;
  }
  for (const f of created) io.out(t().created(f));
  if (updated.length > 0) io.out(t().updated(updated.join(', ')));
  if (nothing && created.length + updated.length === 0) io.out(nothing);
  for (const note of notes) io.error(`drawml: ${file}: ${note}`);
}
