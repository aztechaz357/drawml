import { ARROW_PATTERN, type DiagramNode } from './model';
import { END_LABEL, END_PATTERN, insideCards, parse } from './parser';
import { bodyOf, sectionAt } from './sections';

/** id を書くところ。start から end（0 からの桁）を、nodes のどれかの id に置き換える。 */
export interface IdSlot {
  start: number;
  end: number;
  nodes: DiagramNode[];
}

const WRITTEN = '([\\p{L}\\p{N}_-]*|\\?)$';
const LINE_START = new RegExp(`^\\s*${WRITTEN}`, 'u');
const ARROW_TARGET = new RegExp(
  `^\\s*${END_PATTERN}\\s*${END_LABEL}(?:${ARROW_PATTERN})\\s*${END_LABEL}${WRITTEN}`,
  'u',
);

/**
 * カーソルの位置に id を書くなら、候補を返す。line と column は 0 から。
 * isSpaceTyped は空白を打った直後。字下げのたびに一覧が開かないよう、行頭では出さない。
 */
// @trace SPEC-VSC-012 SPEC-VSC-013
export function completeId(
  text: string,
  line: number,
  column: number,
  isSpaceTyped = false,
): IdSlot | undefined {
  const section = sectionAt(text, line);
  if (!section) return undefined;
  const page = bodyOf(section);
  if (insideCards(section.lines)[line - section.start]) return undefined;
  const raw = section.lines[line - section.start] ?? '';
  const [before, after] = [raw.slice(0, column), raw.slice(column)];
  const target = ARROW_TARGET.exec(before);
  const written = (target ?? LINE_START.exec(before))?.[1];
  if (written === undefined || (!target && isSpaceTyped)) return undefined;
  const rest =
    /^(?:\?|[\p{L}\p{N}_-]*?)(?=\s*(?:<?--|->|<-|-\(o-|-o\)-)|[^\p{L}\p{N}_-]|$)/u.exec(
      after,
    )?.[0] ?? '';
  // 後ろに [ が続くなら、新しい名前を付けているところ
  if (/^\s*\[/.test(after.slice(rest.length))) return undefined;
  return {
    start: column - written.length,
    end: column + rest.length,
    nodes: parse(page).diagram.nodes,
  };
}
