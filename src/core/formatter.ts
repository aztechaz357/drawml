import {
  COLLAPSED,
  type Diagram,
  type DiagramEdge,
  type DiagramNode,
  endText,
  FILL,
  SEPARATOR,
} from './model';

export function escapeLabel(label: string): string {
  return label.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n');
}

/** クラスか表の行。\| は、そのままで元の文字に戻せる。 */
export const escapeMember = (member: string): string =>
  escapeLabel(member).replace(/(?<=^| )\\\\\|(?= |$)/g, '\\|');

/** 矢印の端のラベル。引用符で囲んで書く。 */
export const quoteLabel = (label: string) => `"${escapeLabel(label).replace(/"/g, '\\"')}"`;

// @trace SPEC-DSL-018
export function formatEdge(edge: DiagramEdge): string {
  const { label, arrow, sourceLabel, targetLabel } = edge;
  const start = sourceLabel ? ` ${quoteLabel(sourceLabel)}` : '';
  const end = targetLabel ? ` ${quoteLabel(targetLabel)}` : '';
  const [source, target] = [endText(edge, 'source'), endText(edge, 'target')];
  return `${source}${start} ${arrow}${end} ${target}${label ? ` : ${escapeLabel(label)}` : ''}`;
}

/** 等幅フォントでの幅。日本語などは 2 桁と数える。 */
export function textWidth(text: string): number {
  return [...text].reduce(
    (w, c) =>
      w + (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60]/.test(c) ? 2 : 1),
    0,
  );
}

/** 塗りの色の印。 */
export const fillMark = (fill: string) => `@${FILL}(${fill})`;

/** 形と、色と、折りたたみの印。なければ空文字。 */
export const marksOf = ({ shape, like, fill, collapsed }: DiagramNode) =>
  [
    like === undefined ? shape && `@${shape}` : `@like(${like})`,
    fill && fillMark(fill),
    collapsed && `@${COLLAPSED}`,
  ]
    .filter(Boolean)
    .join(' ');

/** グループの、開く行。 */
export const groupHead = (node: DiagramNode) =>
  ['group', node.id, `[${escapeLabel(node.label)}]`, marksOf(node), '{'].filter(Boolean).join(' ');

function formatLevel(nodes: DiagramNode[], parent: string | null, indent: string): string[] {
  const here = nodes.filter((n) => n.parent === parent);
  const lines: string[] = [];
  // 空行までのまとまりごとに桁をそろえる。整形しても変わらないように、align.ts と合わせる
  const blocks = new Map<DiagramNode, { width: number }>();
  let block = { width: 0 };
  for (const node of here) {
    if (parent === null && node.group) block = { width: 0 };
    if (node.group) continue;
    block.width = Math.max(block.width, textWidth(node.id));
    blocks.set(node, block);
  }
  here.forEach((node, i) => {
    const prev = here[i - 1];
    if (parent === null && prev && (node.group || prev.group)) lines.push('');
    if (node.group) {
      lines.push(`${indent}${groupHead(node)}`);
      lines.push(...formatLevel(nodes, node.id, `${indent}  `));
      lines.push(`${indent}}`);
    } else {
      const pad = ' '.repeat((blocks.get(node)?.width ?? 0) - textWidth(node.id));
      const marks = marksOf(node);
      const head = `${indent}${node.id}${pad} [${escapeLabel(node.label)}]${marks && `  ${marks}`}`;
      const body = bodyOf(node, indent);
      if (body) lines.push(`${head} {`, ...body, `${indent}}`);
      else lines.push(head);
    }
  });
  return lines;
}

/** 表の欄の桁をそろえる。 */
function alignCells(rows: string[]): string[] {
  const table = rows.map((row) => row.split(SEPARATOR).map((cell) => cell.trim()));
  const widths: number[] = [];
  for (const cells of table) {
    // 行の最後の欄は、後ろに続くものがない
    cells.slice(0, -1).forEach((cell, i) => {
      widths[i] = Math.max(widths[i] ?? 0, textWidth(cell));
    });
  }
  return table.map((cells) =>
    cells
      .map((cell, i) =>
        i === cells.length - 1 ? cell : cell + ' '.repeat((widths[i] ?? 0) - textWidth(cell)),
      )
      .join(' | '),
  );
}

/** 要求の欄か、クラスの行か、表の列。中に書くものがなければ undefined。 */
export function bodyOf(
  { shape, requirement, members }: DiagramNode,
  indent: string,
): string[] | undefined {
  if (requirement) {
    return [
      `${indent}  id: ${escapeLabel(requirement.id)}`,
      `${indent}  text: ${escapeLabel(requirement.text)}`,
    ];
  }
  if (!members || members.length === 0) return undefined;
  const rows = members.map(escapeMember);
  return (shape === 'table' ? alignCells(rows) : rows).map((row) => `${indent}  ${row}`);
}

// @trace SPEC-DSL-007
export function format(diagram: Diagram): string {
  const lines = formatLevel(diagram.nodes, null, '');
  if (lines.length > 0 && diagram.edges.length > 0) lines.push('');
  lines.push(...diagram.edges.map(formatEdge));
  return lines.length > 0 ? `${lines.join('\n')}\n` : '';
}
