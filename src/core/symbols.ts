import { GROUP, NODE, unescapeLabel } from './parser';
import { splitText } from './sections';

/** アウトラインの 1 項目。行と桁は 0 から。 */
export interface SymbolItem {
  kind: 'page' | 'group' | 'node';
  /** ラベルかページの名前。なければ、書いてあるもので代える。 */
  name: string;
  /** ページにはない。 */
  id?: string;
  /** 定義した行と、その中の id（ページなら見出し）の範囲。 */
  line: number;
  start: number;
  end: number;
  /** 中身も含めた、最後の行。 */
  lastLine: number;
  children: SymbolItem[];
}

const oneLine = (label: string) => unescapeLabel(label).replace(/\s+/g, ' ').trim();

/**
 * ページ・グループ・図形を、テキストに書いた通りの入れ子で返す。
 * 書いている途中でも使えるよう、読めない行は飛ばす。
 */
// @trace SPEC-VSC-014
export function symbols(text: string): SymbolItem[] {
  return splitText(text).sections.flatMap(({ name, header, lines, start }) => {
    const children = itemsIn(lines, start);
    if (name === undefined) return children;
    const written = header.trim();
    const indent = header.indexOf(written);
    const page: SymbolItem = {
      kind: 'page',
      name: oneLine(name) || written,
      line: start - 1,
      start: indent,
      end: indent + written.length,
      lastLine: start - 1 + lines.length,
      children,
    };
    return [page];
  });
}

function itemsIn(lines: string[], first: number): SymbolItem[] {
  const top: SymbolItem[] = [];
  const open: SymbolItem[] = [];
  let hasRows = false;
  lines.forEach((raw, i) => {
    const line = first + i;
    const body = raw.trim();
    if (body.startsWith('#')) return;
    if (body === '}') {
      const closed = open.pop();
      if (closed) closed.lastLine = line;
      return;
    }
    const group = GROUP.exec(body);
    const found = group ?? NODE.exec(body);
    if (!found) return;
    if (open.at(-1)?.kind === 'node') {
      // 「items [0..*]」は、クラスの行か表の列
      if (hasRows && !group && !found[3]) return;
      // 要求とクラスの中に図形は書けないので、閉じ忘れとみなす
      open.pop();
    }
    hasRows = !group && (found[3] === 'class' || found[3] === 'table');
    const id = found[1] as string;
    const start = raw.indexOf(body) + (found.indices?.[1]?.[0] ?? 0);
    const item: SymbolItem = {
      kind: group ? 'group' : 'node',
      name: oneLine(found[2] ?? '') || id,
      id,
      line,
      start,
      end: start + id.length,
      lastLine: line,
      children: [],
    };
    (open.at(-1)?.children ?? top).push(item);
    if (body.endsWith('{')) open.push(item);
  });
  // 閉じていないグループは、ページの終わりまで続いているとみなす
  for (const item of open) if (item.kind === 'group') item.lastLine = first + lines.length - 1;
  return top;
}
