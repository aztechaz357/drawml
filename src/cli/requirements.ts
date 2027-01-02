import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DIAGRAM, TEXT } from '../core/files';
import { t } from '../core/messages';
import { checkBook, extractBook } from '../core/pages';
import type { ParseError } from '../core/parser';
import { findRequirement, type RequirementRow, traceRequirements } from '../core/trace';
import { read, withoutBom, xmlOf } from './figure';
import { diagramOf, textOf } from './sync';
import { isSkipped } from './watch';

/** 図かテキスト 1 つにある要求。 */
export interface Found {
  rows: RequirementRow[];
  /** テキストの書き間違い。あれば、rows は空。 */
  errors: ParseError[];
  /** 要求を書いてある行（1 から）。図から読んだときは undefined。 */
  lineOf(row: RequirementRow): number | undefined;
}

/** 図は、メモリーの中でテキストに直して読む。図も、テキストも、記憶も書き換えない。 */
// @trace SPEC-CLI-014
export function requirementsOf(file: string): Found {
  if (!DIAGRAM.test(file) && !TEXT.test(file)) throw new Error(t().needEither(file));
  const raw = read(file);
  if (raw === undefined) throw new Error(t().notFound(file));
  if (DIAGRAM.test(file)) {
    const { text } = extractBook(xmlOf(file, raw));
    return { rows: traceRequirements(text), errors: [], lineOf: () => undefined };
  }
  const text = withoutBom(raw);
  const errors = checkBook(text);
  return {
    rows: errors.length > 0 ? [] : traceRequirements(text),
    errors,
    lineOf: (row) => {
      const place = findRequirement(text, row);
      return place && place.line + 1;
    },
  };
}

/**
 * 要求を読むファイル。フォルダなら、その中の図とテキスト。
 * フォルダでは、同じ名前の図とテキストを 2 度数えないように、テキストがあればテキストだけにする。
 */
// @trace SPEC-CLI-015
export function sourcesIn(path: string): string[] {
  if (!statSync(path, { throwIfNoEntry: false })?.isDirectory()) return [path];
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    const file = join(path, entry.name);
    if (entry.isDirectory()) return isSkipped(entry.name) ? [] : sourcesIn(file);
    if (TEXT.test(file)) return [file];
    if (!DIAGRAM.test(file) || existsSync(textOf(file))) return [];
    // 同じ名前の図がいくつもあれば、テキストとそろえるものだけを読む
    return diagramOf(textOf(file)).toLowerCase() === file.toLowerCase() ? [file] : [];
  });
}
