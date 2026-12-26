import { columnRefs } from './columns';
import { ARROW_PATTERN, type DiagramNode, ID_PATTERN } from './model';
import { END_LABEL, END_PATTERN, insideCards, parse } from './parser';
import { bodyOf, sectionAt } from './sections';
import { isCard } from './sysml';

/** id を書くところ。start から end（0 からの桁）を、nodes のどれかの id に置き換える。 */
export interface IdSlot {
  start: number;
  end: number;
  nodes: DiagramNode[];
  /** 表の列を書くところなら、その書き方と、表での行。nodes は空。 */
  columns?: { ref: string; member: string }[];
}

const WRITTEN = '([\\p{L}\\p{N}_-]*|\\?)$';
const LINE_START = new RegExp(`^\\s*${WRITTEN}`, 'u');
const ARROW_TARGET = new RegExp(
  `^\\s*${END_PATTERN}\\s*${END_LABEL}(?:${ARROW_PATTERN})\\s*${END_LABEL}${WRITTEN}`,
  'u',
);

/** 「表.」の後の、書きかけの列。 */
const COLUMN = new RegExp(
  `^\\s*(?:${END_PATTERN}\\s*${END_LABEL}(?:${ARROW_PATTERN})\\s*${END_LABEL})?(${ID_PATTERN})\\.((?:"(?:[^"\\\\]|\\\\.)*"?|[\\p{L}\\p{N}_-]*)(?:#\\d*)?)$`,
  'u',
);
const SAMPLE = new RegExp(`^\\s*(${ID_PATTERN})\\s*\\[.*\\]\\s*@like\\(([\\p{L}\\p{N}_-]*)$`, 'u');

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
  // @trace SPEC-VSC-028
  const sample = SAMPLE.exec(before);
  if (sample) {
    const [, id, typed = ''] = sample;
    const rest = /^[\p{L}\p{N}_-]*/u.exec(after)?.[0] ?? '';
    const nodes = parse(page).diagram.nodes.filter(
      (n) => n.id !== id && !n.group && !isCard(n.shape),
    );
    return { start: column - typed.length, end: column + rest.length, nodes };
  }
  // @trace SPEC-VSC-029
  const [, table, typed = ''] = COLUMN.exec(before) ?? [];
  if (table !== undefined) {
    const members = parse(page).diagram.nodes.find(
      (n) => n.id === table && n.shape === 'table',
    )?.members;
    if (!members) return undefined;
    const rest = (typed.startsWith('"') ? /^[^"]*"?(?:#\d*)?/ : /^[\p{L}\p{N}_]*(?:#\d*)?/u).exec(
      after,
    )?.[0];
    const columns = columnRefs(members).map((ref, i) => ({ ref, member: members[i] as string }));
    return {
      start: column - typed.length,
      end: column + (/^"(?:[^"\\]|\\.)*"/.test(typed) ? 0 : (rest ?? '').length),
      nodes: [],
      columns,
    };
  }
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
