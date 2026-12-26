import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { compareBook, type Difference } from '../core/compare';
import { t } from '../core/messages';
import { checkBook, extractBook, patchBook, pullBook, settleBook } from '../core/pages';
import type { ParseError } from '../core/parser';
import { bodyOf, splitText } from '../core/sections';
import type { Memory } from './memory';

export const DIAGRAM = /\.(drawio|dio)$/i;
export const TEXT = /\.drawml$/i;

export interface Outcome {
  /** 新しく作ったファイル。 */
  created: string[];
  /** 書き換えたファイル。 */
  updated: string[];
  /** 人に知らせること。 */
  notes: string[];
  /** テキストの書き間違い。あれば、何も書いていない。 */
  errors: ParseError[];
}

export const BOM = '\uFEFF';

/** ファイルの中身。なければ undefined。 */
export function read(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw e;
  }
}

const plain = (text: string) => text.replaceAll('\r\n', '\n');
export const withoutBom = (text: string) => (text.startsWith(BOM) ? text.slice(1) : text);

/** テキストと同じ場所にある図。まだなければ、作るときの名前。 */
export function diagramOf(text: string): string {
  const [drawio, dio] = ['.drawio', '.dio'].map((ext) => text.replace(TEXT, ext)) as [
    string,
    string,
  ];
  return !existsSync(drawio) && existsSync(dio) ? dio : drawio;
}

export const textOf = (diagram: string) => diagram.replace(DIAGRAM, '.drawml');

/** 図からテキストを作る。読みにくい id を付け替えたときは、図も書き換える。 */
// @trace SPEC-CLI-001
export function extractFile(diagram: string, memory: Memory, isForced = false): Outcome {
  if (!DIAGRAM.test(diagram)) throw new Error(t().needDiagram(diagram));
  const source = read(diagram);
  if (source === undefined) throw new Error(t().notFound(diagram));
  const target = textOf(diagram);
  const existed = existsSync(target);
  if (existed && !isForced) throw new Error(t().textExists(target));
  const bom = source.startsWith(BOM) ? BOM : '';
  const result = extractBook(withoutBom(source));
  const outcome: Outcome = { created: [], updated: [], notes: [], errors: [] };
  const xml = bom + result.xml;
  if (xml !== source) {
    writeFileSync(diagram, xml);
    outcome.updated.push(diagram);
  }
  writeFileSync(target, result.text);
  memory.set(target, result.text);
  (existed ? outcome.updated : outcome.created).push(target);
  if (result.hidden > 0) outcome.notes.push(t().hiddenShapes(result.hidden));
  return outcome;
}

interface Options {
  /** 保存された側。前回のテキストが分からないときは、こちらを優先する。 */
  saved?: 'text' | 'diagram';
  makeRoom?: boolean;
}

/** 図の変更をテキストに取り込んでから、テキストの変更を図に反映する。 */
// @trace SPEC-CLI-002 SPEC-CLI-003
export function syncFile(text: string, memory: Memory, options: Options = {}): Outcome {
  if (!TEXT.test(text)) throw new Error(t().needText(text));
  // 書く前に、ほかのアプリが保存したら、読み直してやり直す
  for (let i = 0; i < 10; i++) {
    const outcome = trySync(text, memory, options);
    if (outcome) return outcome;
  }
  throw new Error(t().keepsChanging(text));
}

function trySync(
  file: string,
  memory: Memory,
  { saved = 'text', makeRoom = true }: Options,
): Outcome | undefined {
  const outcome: Outcome = { created: [], updated: [], notes: [], errors: [] };
  const target = diagramOf(file);
  const [rawText, rawSource] = [read(file), read(target)];
  if (rawText === undefined) throw new Error(t().notFound(file));
  const text = withoutBom(rawText);
  const source = withoutBom(rawSource ?? '');
  outcome.errors = checkBook(text);
  if (outcome.errors.length > 0) return outcome;

  const base = memory.get(file);
  const isNew = source.trim() === '';
  if (isNew && saved === 'diagram') return outcome;
  // 前回のテキストが分からないと、違いがどちらの編集か見分けられない。
  // 図から取り込むと、テキストで変えたところを元に戻してしまうので、テキストだけを使う
  const pulled =
    isNew || (base === undefined && saved === 'text')
      ? { text, xml: source, base: undefined, conflicts: [] }
      : pullBook(source, text, base);
  const patched = patchBook(pulled.xml, pulled.text, pulled.base, makeRoom);
  const settled = settleBook(patched.xml, pulled.text);

  // 先に図を書く。テキストを先に書いて途中で止まると、付け替える前の id をまた取り込んでしまう
  if (patched.xml !== source) {
    if (read(target) !== rawSource || read(file) !== rawText) return undefined;
    writeFileSync(target, rawSource?.startsWith(BOM) ? BOM + patched.xml : patched.xml);
    (rawSource === undefined ? outcome.created : outcome.updated).push(target);
  }
  if (settled !== text) {
    if (read(file) !== rawText) return undefined;
    writeFileSync(file, rawText.startsWith(BOM) ? BOM + settled : settled);
    outcome.updated.push(file);
  }
  memory.set(file, settled);
  outcome.notes.push(...pulled.conflicts, ...patched.warnings);
  if (patched.pushed > 0) outcome.notes.push(t().pushedDown(patched.pushed));
  return outcome;
}

/** 書き間違いと、図とテキストの違いを調べる。ファイルも記憶も使わず、何も書かない。 */
// @trace SPEC-CLI-009
export function checkFile(file: string): { errors: ParseError[]; differences: Difference[] } {
  const path = textOf(file);
  if (!TEXT.test(path)) throw new Error(t().needText(file));
  const raw = read(path);
  if (raw === undefined) throw new Error(t().notFound(path));
  const text = withoutBom(raw);
  const errors = checkBook(text);
  if (errors.length > 0) return { errors, differences: [] };
  const source = withoutBom(read(diagramOf(path)) ?? '');
  if (source.trim() === '') throw new Error(t().noDiagram(diagramOf(path)));
  return { errors, differences: compareBook(source, text) };
}

/** 記憶がなく、図とテキストがそろっていれば、今のテキストを覚える。 */
export function rememberFile(file: string, memory: Memory): void {
  const [text, source] = [withoutBom(read(file) ?? ''), withoutBom(read(diagramOf(file)) ?? '')];
  if (source.trim() === '' || memory.get(file) !== undefined) return;
  if (checkBook(text).length > 0) return;
  const pulled = pullBook(source, text);
  // 見出しのないテキストには、図のほかのページが足される。最初のページがそろっていればよい
  const [first] = splitText(pulled.text).sections;
  const isFirst = first !== undefined && bodyOf(first).trimEnd() === plain(text).trimEnd();
  const isSame = (pulled.text === text || isFirst) && !patchBook(source, text).changed;
  if (isSame) memory.set(file, text);
}
