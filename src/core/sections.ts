import { escapeLabel } from './formatter';
import { t } from './messages';
import type { Diagram } from './model';
import { type ParseError, parse, unescapeLabel } from './parser';

/** テキストの、1 ページ分。 */
export interface Section {
  /** 見出しに書いたページの名前。見出しのないテキストなら undefined。 */
  name: string | undefined;
  /** 見出しの行。 */
  header: string;
  /** 見出しの次から、次の見出しの前までの行。 */
  lines: string[];
  /** lines の最初の行番号（0 から）。 */
  start: number;
}

const HEADER = /^\s*===\s*(.*?)\s*$/;

/** ページごとに分ける。見出しがなければ、全体を 1 ページとする。preamble は最初の見出しより前の行。 */
// @trace SPEC-DSL-013
export function splitText(text: string): { preamble: string[]; sections: Section[] } {
  const preamble: string[] = [];
  const sections: Section[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const name = HEADER.exec(raw)?.[1];
    if (name !== undefined) {
      sections.push({ name: unescapeLabel(name), header: raw, lines: [], start: i + 1 });
    } else (sections.at(-1)?.lines ?? preamble).push(raw);
  });
  if (sections.length > 0) return { preamble, sections };
  return { preamble: [], sections: [{ name: undefined, header: '', lines: preamble, start: 0 }] };
}

export const headerOf = (name: string) => `=== ${escapeLabel(name)}`;

export const bodyOf = (section: Section) => section.lines.join('\n');

/** その行（0 から）があるページ。見出しの行と、最初の見出しより前なら undefined。 */
export function sectionAt(text: string, line: number): Section | undefined {
  return splitText(text).sections.find((s) => line >= s.start && line < s.start + s.lines.length);
}

/** 全ページの書き間違い。行番号は、テキスト全体での番号。 */
export function checkBook(text: string): ParseError[] {
  const { preamble, sections } = splitText(text);
  const errors = preamble.flatMap((raw, i): ParseError[] => {
    const body = raw.trim();
    if (body === '' || body.startsWith('#')) return [];
    const start = raw.indexOf(body);
    return [{ line: i + 1, start, end: start + body.length, message: t().outsidePage }];
  });
  for (const s of sections) {
    for (const e of parse(bodyOf(s)).errors) errors.push({ ...e, line: e.line + s.start });
  }
  return errors;
}

/** ページごとの名前と構造。 */
export function readBook(text: string): { name: string | undefined; diagram: Diagram }[] {
  return splitText(text).sections.map((s) => ({
    name: s.name,
    diagram: parse(bodyOf(s)).diagram,
  }));
}
