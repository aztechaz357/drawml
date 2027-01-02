import { t } from './messages';
import { canonical, type DiagramEdge, flipArrow, LOOSE } from './model';
import { mentions } from './rename';
import { readBook } from './sections';

/** 要求と直接つながる相手。 */
export interface Partner {
  id: string;
  label: string;
}

/** 要求 1 つ分の行。 */
export interface RequirementRow {
  /** 何番目のページか（見出しの番号。0 から）。 */
  page: number;
  /** 見出しのないテキストなら undefined。 */
  pageName: string | undefined;
  /** 矢印で使うノードの id。 */
  id: string;
  /** 要求番号（id: の値）。 */
  number: string;
  name: string;
  satisfy: Partner[];
  verify: Partner[];
}

/** 一覧に出す関係。 */
export const KINDS = ['satisfy', 'verify'] as const;
export type Kind = (typeof KINDS)[number];

/** 右から左へ書いた点線（R1 <-- T1）も、左から右へ読み替える。 */
const forward = (e: DiagramEdge): DiagramEdge =>
  canonical(
    e.arrow === '<--' ? { ...e, source: e.target, target: e.source, arrow: flipArrow(e.arrow) } : e,
  );

/** 要求ごとに、その要求へ向かう satisfy と verify の相手を集める。書いてある順。 */
// @trace SPEC-VSC-025
export function traceRequirements(text: string): RequirementRow[] {
  return readBook(text).flatMap(({ name: pageName, diagram }, page) => {
    const labels = new Map(diagram.nodes.map((n) => [n.id, n.label]));
    const edges = diagram.edges.map(forward);
    const partners = (id: string, kind: Kind): Partner[] => {
      const found = edges.filter(
        (e) => e.target === id && e.source !== LOOSE && e.arrow === `-${kind}->`,
      );
      return [...new Set(found.map((e) => e.source))].map((source) => ({
        id: source,
        label: labels.get(source) ?? '',
      }));
    };
    return diagram.nodes.flatMap(({ id, label, requirement }) =>
      requirement
        ? [
            {
              page,
              pageName,
              id,
              number: requirement.id,
              name: label,
              satisfy: partners(id, 'satisfy'),
              verify: partners(id, 'verify'),
            },
          ]
        : [],
    );
  });
}

/** 一覧の行が指す要求。一覧を作った後にテキストが変わっていることもある。 */
export type RowKey = Pick<RequirementRow, 'page' | 'pageName' | 'id'>;

/** 今のテキストで、その要求を定義しているところ（0 から）。なくなっていれば undefined。 */
// @trace SPEC-VSC-026
export function findRequirement(
  text: string,
  { page, pageName, id }: RowKey,
): { line: number; start: number } | undefined {
  const rows = traceRequirements(text).filter((r) => r.id === id && r.pageName === pageName);
  // 同じ名前のページが複数あれば、一覧を作ったときと同じ番号のものに限る
  const found = rows.length === 1 ? rows[0] : rows.find((r) => r.page === page);
  if (!found) return undefined;
  const at = found.pageName === undefined ? 0 : found.page + 1;
  return mentions(text).find((m) => m.isDefinition && m.page === at && m.id === id);
}

/** 番号も名前も空なら、どの要求か分かるように id を出す。 */
const nameOf = (r: RequirementRow) => r.name || (r.number ? '' : r.id);

/** 表の見出し。ページの欄は、見出しのあるテキストのときだけ出す。 */
const headOf = (isPaged: boolean) => {
  const words = t();
  return [...(isPaged ? [words.listPage] : []), words.listNumber, words.listName, ...KINDS];
};

/** Markdown の表の欄。書いた文字がそのまま見えるように、記号の働きを止める。 */
const cellOf = (text: string) =>
  text
    .replace(/\s*\n\s*/g, ' ')
    .replace(/[\\`*[<|~]|&(?=#?\w+;)|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\$&');

/** 一覧を Markdown の表にする。file のある行があれば、ファイルの欄も出す。 */
// @trace SPEC-CLI-014
export function traceMarkdown(rows: (RequirementRow & { file?: string })[]): string {
  const hasFile = rows.some((r) => r.file !== undefined);
  const isPaged = rows.some((r) => r.pageName !== undefined);
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
  const head = [...(hasFile ? [t().listFile] : []), ...headOf(isPaged)];
  const partners = (list: Partner[]) =>
    list.map(({ id, label }) => (label && label !== id ? `${id} ${label}` : id)).join(', ') ||
    t().listNone;
  const body = rows.map((r) => [
    ...(hasFile ? [r.file ?? ''] : []),
    ...(isPaged ? [r.pageName ?? ''] : []),
    r.number,
    nameOf(r),
    ...KINDS.map((k) => partners(r[k])),
  ]);
  return [head, head.map(() => '---'), ...body.map((cells) => cells.map(cellOf))]
    .map(line)
    .join('\n');
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`).replace(/\n/g, ' ');

/** 一覧の画面。行を押すと、その行の番号を拡張機能に送る。nonce のない、ほかのプログラムは動かない。 */
// @trace SPEC-VSC-026
export function traceHtml(
  rows: RequirementRow[],
  nonce: string,
  language: string,
  problem = '',
): string {
  const words = t();
  const isPaged = rows.some((r) => r.pageName !== undefined);
  const head = headOf(isPaged);
  const partner = ({ id, label }: Partner) =>
    `<div>${escapeHtml(id)}${label && label !== id ? ` <small>${escapeHtml(label)}</small>` : ''}</div>`;
  const cell = (list: Partner[]) =>
    list.length > 0
      ? `<td>${list.map(partner).join('')}</td>`
      : `<td class="none">${escapeHtml(words.listNone)}</td>`;
  const link = (i: number, text: string) =>
    text ? `<button data-row="${i}">${escapeHtml(text)}</button>` : '';
  const body = rows.map((r, i) => {
    return `<tr>${isPaged ? `<td>${escapeHtml(r.pageName ?? '')}</td>` : ''}<td>${link(i, r.number)}</td><td>${link(i, nameOf(r))}</td>${KINDS.map((k) => cell(r[k])).join('')}</tr>`;
  });
  const content = problem
    ? `<p role="alert">${escapeHtml(problem)}</p>`
    : `<table><thead><tr>${head.map((h) => `<th scope="col">${escapeHtml(h)}</th>`).join('')}</tr></thead>
<tbody>
${body.join('\n')}
</tbody></table>
<p>${escapeHtml(words.listNote)}</p>`;
  return `<!DOCTYPE html>
<html lang="${escapeHtml(language)}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
<title>${escapeHtml(words.listTitle)}</title>
<style nonce="${nonce}">
body { padding: 12px 16px; }
table { border-collapse: collapse; }
th, td { padding: 4px 12px; text-align: left; vertical-align: top; border-bottom: 1px solid var(--vscode-panel-border, #8884); }
button { padding: 0; border: 0; background: none; font: inherit; text-align: left; cursor: pointer; color: var(--vscode-textLink-foreground); }
button:hover { text-decoration: underline; }
button:focus-visible { outline: 1px solid var(--vscode-focusBorder); }
small, p { color: var(--vscode-descriptionForeground); }
.none { color: var(--vscode-editorWarning-foreground); }
</style>
</head>
<body>
${content}
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
document.addEventListener('click', (e) => {
  const button = e.target.closest('button[data-row]');
  if (button) vscode.postMessage(Number(button.dataset.row));
});
</script>
</body>
</html>`;
}
