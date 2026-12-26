import { textWidth } from './formatter';
import { resolveShape } from './icons';
import { EDGE, EDGE_PARTS, endSpan, FIELD, GROUP, NODE } from './parser';
import { checkBook, splitText } from './sections';

/** 桁をそろえる行。cells は、図形なら id・ラベル・形・{、矢印なら元・矢印・先・ラベル。 */
interface Row {
  line: number;
  cells: (Cell | undefined)[];
}

interface Cell {
  text: string;
  /** 今の、直前の空白の幅。 */
  gap: number;
  /** 今の、行の中での桁。 */
  column: number;
}

/** 列ごとの、詰めて書くときの空白の幅と、いつも桁をそろえるか。 */
interface Column {
  gap: number;
  isAlways?: boolean;
}
const NODE_COLUMNS: Column[] = [{ gap: 0 }, { gap: 1, isAlways: true }, { gap: 2 }, { gap: 1 }];
const EDGE_COLUMNS: Column[] = [{ gap: 0 }, { gap: 1 }, { gap: 1 }, { gap: 1 }];

/** まだ閉じていないもの。ページ全体も、開いたままのグループとみなす。 */
interface Open {
  kind: 'group' | 'requirement' | 'rows';
  /** 前の空行から後の、図形の行と矢印の行。 */
  nodes: Row[];
  edges: Row[];
}
const opened = (kind: Open['kind']): Open => ({ kind, nodes: [], edges: [] });

/**
 * 字下げと桁をそろえる。変えるのは、ラベルなどの外にある空白だけ。
 * 書き間違いのある行は、そのまま残す。
 */
// @trace SPEC-DSL-020
export function alignText(text: string): string {
  const broken = new Set(checkBook(text).map((e) => e.line - 1));
  const { preamble, sections } = splitText(text);
  const out = preamble.map((raw, i) => (broken.has(i) ? raw : raw.trim()));
  for (const { name, header, lines, start } of sections) {
    if (name !== undefined) out.push(header.trim().replace(/^===\s*(?=\S)/, '=== '));
    out.push(...alignPage(lines, (line) => broken.has(start + line)));
  }
  return out.join(text.includes('\r\n') ? '\r\n' : '\n');
}

function alignPage(lines: string[], isBroken: (line: number) => boolean): string[] {
  const out = [...lines];
  const open = [opened('group')];
  // { と } が合わないと、どこまでが中身か分からないので、字下げは今のままにする
  let isMatched = true;
  const depths: number[] = [];
  const blocks: [Row[], Column[]][] = [];
  const flush = (level: Open) => {
    blocks.push([level.nodes, NODE_COLUMNS], [level.edges, EDGE_COLUMNS]);
    level.nodes = [];
    level.edges = [];
  };

  lines.forEach((raw, line) => {
    const body = raw.trim();
    const here = open.at(-1) as Open;
    out[line] = body;
    depths[line] = open.length - 1;
    if (body === '}') {
      if (open.length === 1) isMatched = false;
      else {
        depths[line] = open.length - 2;
        flush(open.pop() as Open);
      }
    } else if (here.kind === 'requirement') {
      out[line] = body.replace(FIELD, (_, key: string, value: string) => `${key}: ${value}`);
      return;
    }
    if (here.kind !== 'group' || body === '}' || body.startsWith('#')) return;
    if (body === '') flush(here);
    const group = GROUP.exec(body);
    if (group) {
      const [, id, label, shape, fill, mark] = group;
      const parts = ['group', id, label !== undefined && `[${label}]`, shape && `@${shape}`];
      if (fill) parts.push(`@${fill}`);
      if (mark) parts.push(`@${mark}`);
      parts.push('{');
      out[line] = parts.filter(Boolean).join(' ');
      open.push(opened('group'));
      return;
    }
    const edge = EDGE.exec(body);
    const node = edge ? null : NODE.exec(body);
    if (!isBroken(line)) {
      if (edge) here.edges.push({ line, cells: edgeCells(body, edge) });
      if (node) here.nodes.push({ line, cells: nodeCells(body, node) });
    }
    if (node?.[6])
      open.push(opened(resolveShape(node[3] ?? '') === 'requirement' ? 'requirement' : 'rows'));
  });
  if (open.length > 1) isMatched = false;
  for (const level of open) flush(level);

  for (const [rows, columns] of blocks) alignRows(rows, columns, out);
  return out.map((body, line) => {
    const raw = lines[line] as string;
    if (isBroken(line)) return raw;
    const indent = isMatched ? '  '.repeat(depths[line] ?? 0) : (/^\s*/.exec(raw)?.[0] ?? '');
    return body === '' ? '' : indent + body;
  });
}

/** body の start から end までを、列の 1 つにする。from は、直前の列の終わり。 */
const cellAt = (body: string, from: number, start: number, end: number): Cell => ({
  text: body.slice(start, end),
  gap: textWidth(body.slice(from, start)),
  column: textWidth(body.slice(0, start)),
});

function nodeCells(body: string, found: RegExpExecArray): Row['cells'] {
  const [, id, label, shape, fill, mark, brace] = found.indices ?? [];
  if (!id || !label) return [];
  const end = label[1] + 1;
  // 形と、色と、折りたたみの印は、1 つの列にまとめる
  const [first, last] = [shape ?? fill ?? mark, mark ?? fill ?? shape];
  const marks = first && last && cellAt(body, end, first[0] - 1, last[1]);
  if (marks) marks.text = marks.text.replace(/\s+/g, ' ');
  return [
    cellAt(body, 0, id[0], id[1]),
    cellAt(body, id[1], label[0] - 1, end),
    marks,
    brace && cellAt(body, last?.[1] ?? end, brace[0], brace[1]),
  ];
}

function edgeCells(body: string, found: RegExpExecArray): Row['cells'] {
  const at = (name: keyof typeof EDGE_PARTS) => found.indices?.[EDGE_PARTS[name]];
  const [source, arrow, target] = [endSpan(found, 'source'), at('arrow'), endSpan(found, 'target')];
  if (!source || !arrow || !target) return [];
  // 端のラベルは、矢印と一緒に動かす
  const [before, after] = [at('sourceLabel'), at('targetLabel')];
  const [start, end] = [before ? before[0] - 1 : arrow[0], after ? after[1] + 1 : arrow[1]];
  const parts = [before, arrow, after].flatMap((part) => {
    if (!part) return [];
    const text = body.slice(...part);
    return part === arrow ? text : `"${text}"`;
  });
  const colon = body.indexOf(':', target[1]);
  const label = colon < 0 ? undefined : cellAt(body, target[1], colon, body.length);
  if (label) label.text = label.text.replace(/^:\s*(?=\S)/, ': ');
  return [
    cellAt(body, 0, source[0], source[1]),
    { ...cellAt(body, source[1], start, end), text: parts.join(' ') },
    cellAt(body, end, target[0], target[1]),
    label,
  ];
}

/** 空行までのまとまりの桁をそろえる。1 行足しても、離れた行には差分を出さない。 */
function alignRows(rows: Row[], columns: Column[], out: string[]): void {
  for (const { line } of rows) out[line] = '';
  columns.forEach(({ gap, isAlways }, n) => {
    const found = rows.flatMap(({ line, cells }) => {
      const cell = cells[n];
      return cell ? [{ line, cell, width: textWidth(out[line] as string) }] : [];
    });
    // 書いた人がそろえていない列は、詰める。長い行を 1 つ足しただけで、全部の行が変わらないようにする
    const isAligned =
      isAlways ||
      found.some(
        (a) => a.cell.gap > gap && found.some((b) => a !== b && a.cell.column === b.cell.column),
      );
    const column = Math.max(0, ...found.map((f) => f.width)) + gap;
    for (const { line, cell, width } of found) {
      out[line] += ' '.repeat(isAligned ? column - width : gap) + cell.text;
    }
  });
}
