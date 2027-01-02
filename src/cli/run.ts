import { statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { t } from '../core/messages';
import { KINDS, type Kind, type RequirementRow, traceMarkdown } from '../core/trace';
import { Memory } from './memory';
import { requirementsOf, sourcesIn } from './requirements';
import { checkFile, extractFile, type Outcome, syncFile, textOf } from './sync';
import { arrangeFile, choosePage, figureOf, rerouteFile, undoFile } from './tidy';
import { textsIn, Watcher } from './watch';

export interface Io {
  out(line: string): void;
  error(line: string): void;
  version: string;
  memory?: Memory;
  /** 中断（Ctrl+C）されたら終わる。 */
  stopped?: Promise<void>;
}

const COMMANDS = [
  'extract',
  'apply',
  'watch',
  'check',
  'requirements',
  'reroute',
  'arrange',
  'undo',
];
/** ファイルを省くと、今のフォルダに働くもの。 */
const FOLDER_COMMANDS = ['watch', 'check', 'requirements'];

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
  if (values.page !== undefined && command !== 'arrange') {
    return misused(t().wrongOption('--page', command));
  }
  const required = values.require ?? [];
  if (required.length > 0 && command !== 'requirements') {
    return misused(t().wrongOption('--require', command));
  }
  const wrong = required.find((kind) => !isKind(kind));
  if (wrong !== undefined) return misused(t().wrongKind(wrong));
  if (files.length === 0 && !FOLDER_COMMANDS.includes(command))
    return misused(t().noFiles(command));

  if (command === 'check') return check(io, files.length > 0 ? files : ['.']);
  if (command === 'requirements') {
    return requirements(io, files.length > 0 ? files : ['.'], required.filter(isKind));
  }

  const memory = io.memory ?? new Memory();
  if (command === 'arrange') return arrange(io, files, memory, values.page);
  if (command === 'reroute' || command === 'undo') {
    return each(io, files, (file) => {
      const diagram = figureOf(file);
      if (command === 'reroute') return reroute(io, diagram, memory);
      undoFile(diagram, memory);
      io.out(t().undone(diagram));
    });
  }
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
  return each(io, files, (file) => {
    const outcome =
      command === 'extract'
        ? extractFile(file, memory, values.force)
        : syncFile(file, memory, { makeRoom });
    show(io, file, outcome, t().upToDate(file));
    return outcome.errors.length === 0;
  });
}

/** ファイルごとに行う。1 つが失敗しても、残りは続ける。false が返るか例外なら、終了コードは 1。 */
function each(io: Io, files: string[], work: (file: string) => unknown): number {
  let code = 0;
  for (const file of files) {
    try {
      if (work(file) === false) code = 1;
    } catch (e) {
      io.error(`drawml: ${(e as Error).message}`);
      code = 1;
    }
  }
  return code;
}

function reroute(io: Io, diagram: string, memory: Memory): void {
  const { moved, left } = rerouteFile(diagram, memory);
  if (moved > 0) {
    io.out(`${diagram}: ${t().rerouted(moved)}`);
    io.out(t().howToUndo(diagram));
  } else if (left === 0) io.out(`${diagram}: ${t().nothingToReroute}`);
  if (left > 0) io.error(`drawml: ${diagram}: ${t().notRerouted(left)}`);
}

/** どのファイルのページも決まってから、並べ直す。決まらないものがあれば、何も書かずに 2 を返す。 */
// @trace SPEC-CLI-012
function arrange(io: Io, files: string[], memory: Memory, wanted?: string): number {
  const pages = new Map<string, number>();
  let isUnclear = false;
  const code = each(io, files, (file) => {
    const diagram = figureOf(file);
    const { page, names } = choosePage(diagram, wanted);
    if (page !== undefined) {
      pages.set(diagram, page);
      return;
    }
    isUnclear = true;
    io.error(`drawml: ${diagram}: ${t().choosePage(wanted)}`);
    for (const [i, name] of names.entries()) io.error(`  ${i + 1}: ${name}`);
  });
  if (isUnclear) return 2;
  const arranged = each(io, [...pages.keys()], (diagram) => {
    const isChanged = arrangeFile(diagram, pages.get(diagram) ?? 0, memory);
    io.out(`${diagram}: ${isChanged ? t().rearranged : t().alreadyArranged}`);
    if (isChanged) io.out(t().howToUndo(diagram));
  });
  return Math.max(code, arranged);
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

const isKind = (kind: string): kind is Kind => (KINDS as readonly string[]).includes(kind);

/** 要求の表を標準出力に出す。読めないものか、required の相手がない要求があれば 1 を返す。 */
// @trace SPEC-CLI-014 SPEC-CLI-015 SPEC-CLI-016
function requirements(io: Io, paths: string[], required: Kind[]): number {
  const rows: (RequirementRow & { file: string })[] = [];
  const missing: string[] = [];
  let bad = 0;
  const files = [...new Map(paths.flatMap(sourcesIn).map((f) => [resolve(f), f])).values()];
  const code = each(io, files, (file) => {
    const found = requirementsOf(file);
    for (const e of found.errors) io.error(`${file}:${e.line}:${e.start + 1}: ${e.message}`);
    for (const row of found.rows) {
      // どの OS でも同じ表になるように、区切りをそろえる
      rows.push({ ...row, file: file.split(sep).join('/') });
      const lacks = required.filter((kind) => row[kind].length === 0);
      if (lacks.length === 0) continue;
      bad++;
      const line = found.lineOf(row);
      const page = row.pageName === undefined ? '' : `${row.pageName}: `;
      const name = [row.number, row.name].filter((s) => s !== '').join(' ') || row.id;
      for (const kind of lacks) {
        const place = `${file}:${line === undefined ? '' : `${line}:`}`;
        missing.push(`${place} ${page}${t().noPartner(name.replace(/\s*\n\s*/g, ' '), kind)}`);
      }
    }
    return found.errors.length === 0;
  });
  if (rows.length === 0) {
    // 場所の書き間違いで、何も調べずに成功したように見せない
    if (code === 0) io.error(`drawml: ${t().noRequirementsIn(paths.join(', '))}`);
    return 1;
  }
  // ファイルを 1 つだけ指定したときは、どの図か分かっているので、ファイルの欄を出さない
  const isOne = files.length === 1 && paths.includes(files[0] as string);
  io.out(traceMarkdown(isOne ? rows.map((r) => ({ ...r, file: undefined })) : rows));
  for (const line of missing) io.error(line);
  if (bad > 0) io.error(`drawml: ${t().partnersMissing(bad, rows.length)}`);
  return bad > 0 ? 1 : code;
}

const parse = (args: string[]) =>
  parseArgs({
    args,
    allowPositionals: true,
    options: {
      force: { type: 'boolean' },
      'no-make-room': { type: 'boolean' },
      page: { type: 'string' },
      require: { type: 'string', multiple: true },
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
