import { randomUUID } from 'node:crypto';
import * as vscode from 'vscode';
import { t } from '../core/messages';
import { checkBook } from '../core/sections';
import { findRequirement, type RequirementRow, traceHtml, traceRequirements } from '../core/trace';

interface Shown {
  panel: vscode.WebviewPanel;
  uri: vscode.Uri;
  rows: RequirementRow[];
}

/** 要求の一覧を、テキストの横に開く。テキストも図も書き換えない。 */
// @trace SPEC-VSC-026
export class RequirementList implements vscode.Disposable {
  private readonly shown = new Map<string, Shown>();

  constructor(private readonly report: (action: () => Promise<void>) => Promise<void>) {}

  /** 一覧の画面を見ているとき、その元のテキスト。そのまま実行し直せるようにする。 */
  get activeUri(): vscode.Uri | undefined {
    return [...this.shown.values()].find(({ panel }) => panel.active)?.uri;
  }

  async show(uri: vscode.Uri): Promise<void> {
    const doc = await vscode.workspace.openTextDocument(uri);
    const text = doc.getText();
    const hasErrors = checkBook(text).length > 0;
    const rows = hasErrors ? [] : traceRequirements(text);
    const problem = hasErrors ? t().errorsNoTrace : rows.length === 0 ? t().noRequirements : '';
    const known = this.shown.get(uri.toString());
    // 開いてある一覧に、前の内容を残さない
    if (known) this.fill(known, rows, problem);
    if (problem) throw new Error(problem);
    if (known) known.panel.reveal(undefined, true);
    else this.fill(this.open(uri), rows, '');
  }

  dispose(): void {
    for (const { panel } of [...this.shown.values()]) panel.dispose();
  }

  private open(uri: vscode.Uri): Shown {
    const file = uri.path.slice(uri.path.lastIndexOf('/') + 1);
    const panel = vscode.window.createWebviewPanel(
      'drawml.requirements',
      `${t().listTitle}: ${file}`,
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
      { enableScripts: true, localResourceRoots: [] },
    );
    const shown: Shown = { panel, uri, rows: [] };
    this.shown.set(uri.toString(), shown);
    panel.onDidDispose(() => this.shown.delete(uri.toString()));
    panel.webview.onDidReceiveMessage((row: unknown) => this.report(() => this.jump(shown, row)));
    return shown;
  }

  private fill(shown: Shown, rows: RequirementRow[], problem: string): void {
    shown.rows = rows;
    shown.panel.webview.html = traceHtml(rows, randomUUID(), vscode.env.language, problem);
  }

  private async jump({ uri, rows }: Shown, index: unknown): Promise<void> {
    const row = rows[Number(index)];
    if (!row) return;
    const doc = await vscode.workspace.openTextDocument(uri);
    const at = findRequirement(doc.getText(), row);
    if (!at) throw new Error(t().requirementGone(row.number || row.name || row.id));
    const position = new vscode.Position(at.line, at.start);
    await vscode.window.showTextDocument(doc, {
      viewColumn: columnOf(uri),
      selection: new vscode.Range(position, position),
    });
  }
}

/** そのテキストを開いてある列。閉じていれば、いちばん左。 */
const columnOf = (uri: vscode.Uri) =>
  vscode.window.tabGroups.all.find((g) =>
    g.tabs.some(
      ({ input }) =>
        input instanceof vscode.TabInputText && input.uri.toString() === uri.toString(),
    ),
  )?.viewColumn ?? vscode.ViewColumn.One;
