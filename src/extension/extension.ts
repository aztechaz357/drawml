import * as vscode from 'vscode';
import { extract } from '../core/extract';
import { parse } from '../core/parser';
import { patch } from '../core/patch';

const LANGUAGE = 'drawml';

export function activate(context: vscode.ExtensionContext): void {
  const problems = vscode.languages.createDiagnosticCollection(LANGUAGE);
  const sync = new Sync(context.workspaceState);
  const check = (doc: vscode.TextDocument) => {
    if (doc.languageId === LANGUAGE) problems.set(doc.uri, diagnose(doc));
  };
  const opened = (doc: vscode.TextDocument) => {
    if (doc.languageId !== LANGUAGE) return;
    sync.remember(doc);
    check(doc);
  };

  context.subscriptions.push(
    problems,
    vscode.workspace.onDidOpenTextDocument(opened),
    vscode.workspace.onDidChangeTextDocument((e) => check(e.document)),
    vscode.workspace.onDidCloseTextDocument((doc) => problems.delete(doc.uri)),
    vscode.workspace.onDidSaveTextDocument((doc) => {
      if (doc.languageId === LANGUAGE && doc.uri.scheme === 'file')
        return report(() => sync.apply(doc));
    }),
    vscode.commands.registerCommand('drawml.extract', (uri?: vscode.Uri) =>
      report(() => sync.extract(uri ?? activeUri())),
    ),
    vscode.commands.registerCommand('drawml.openDiagram', () => report(openDiagram)),
  );
  vscode.workspace.textDocuments.forEach(opened);
}

function diagnose(doc: vscode.TextDocument): vscode.Diagnostic[] {
  return parse(doc.getText()).errors.map((e) => {
    const range = new vscode.Range(e.line - 1, e.start, e.line - 1, e.end);
    const found = new vscode.Diagnostic(range, e.message, vscode.DiagnosticSeverity.Error);
    found.source = LANGUAGE;
    return found;
  });
}

async function report(action: () => Promise<void>): Promise<void> {
  try {
    await action();
  } catch (e) {
    vscode.window.showErrorMessage(`drawml: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** 今開いているタブのファイル。Draw.io の画面のように、文字の編集画面でないものも含む。 */
function activeUri(): vscode.Uri | undefined {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  if (input instanceof vscode.TabInputText || input instanceof vscode.TabInputCustom)
    return input.uri;
  return undefined;
}

function sibling(uri: vscode.Uri, extension: string): vscode.Uri {
  return uri.with({ path: uri.path.replace(/\.(drawml|drawio|dio)$/i, extension) });
}

async function exists(uri: vscode.Uri): Promise<boolean> {
  return vscode.workspace.fs.stat(uri).then(
    () => true,
    () => false,
  );
}

async function diagramOf(text: vscode.Uri): Promise<vscode.Uri> {
  const dio = sibling(text, '.dio');
  const drawio = sibling(text, '.drawio');
  return !(await exists(drawio)) && (await exists(dio)) ? dio : drawio;
}

async function openDiagram(): Promise<void> {
  const uri = activeUri();
  if (!uri?.path.endsWith('.drawml')) throw new Error('.drawml を開いてから実行してください');
  const target = await diagramOf(uri);
  if (!(await exists(target)))
    throw new Error('図がまだありません。.drawml を保存すると作られます');
  await vscode.commands.executeCommand('vscode.open', target, vscode.ViewColumn.Beside);
}

/** 図のファイルを書き換えて保存する。開かれていれば、その画面にも反映される。 */
async function writeText(uri: vscode.Uri, text: string): Promise<void> {
  if (!(await exists(uri))) {
    await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(text));
    return;
  }
  const doc = await vscode.workspace.openTextDocument(uri);
  const edit = new vscode.WorkspaceEdit();
  edit.replace(uri, new vscode.Range(0, 0, doc.lineCount, 0), text);
  if (!(await vscode.workspace.applyEdit(edit)) || !(await doc.save())) {
    throw new Error(`${vscode.workspace.asRelativePath(uri)} に書き込めませんでした`);
  }
}

class Sync {
  constructor(private readonly memory: vscode.Memento) {}

  /** 前回反映したテキストの記憶がなければ、開いたときの内容を使う。 */
  remember(doc: vscode.TextDocument): void {
    if (doc.isDirty || this.base(doc.uri) !== undefined || parse(doc.getText()).errors.length > 0) {
      return;
    }
    void this.setBase(doc.uri, doc.getText());
  }

  async apply(doc: vscode.TextDocument): Promise<void> {
    const text = doc.getText();
    const { diagram, errors } = parse(text);
    if (errors.length > 0) {
      vscode.window.setStatusBarMessage(
        '$(error) drawml: 書き間違いがあるため、反映していません',
        5000,
      );
      return;
    }
    const target = await diagramOf(doc.uri);
    const source = (await exists(target))
      ? (await vscode.workspace.openTextDocument(target)).getText()
      : '';
    const last = this.base(doc.uri);
    const result = patch(source, diagram, last === undefined ? undefined : parse(last).diagram);
    if (result.changed) await writeText(target, result.xml);
    await this.setBase(doc.uri, text);
    const name = vscode.workspace.asRelativePath(target);
    const message = result.changed ? `${name} に反映しました` : '図に変更はありません';
    vscode.window.setStatusBarMessage(`$(check) drawml: ${message}`, 5000);
    if (result.warnings.length > 0) {
      vscode.window.showWarningMessage(`drawml: ${result.warnings.join(' / ')}`);
    }
  }

  async extract(uri: vscode.Uri | undefined): Promise<void> {
    if (!uri || !/\.(drawio|dio)$/i.test(uri.path)) {
      throw new Error('.drawio を開くか、エクスプローラーで右クリックして実行してください');
    }
    const source = (await vscode.workspace.openTextDocument(uri)).getText();
    const result = extract(source);
    const target = sibling(uri, '.drawml');
    if (await exists(target)) {
      const name = vscode.workspace.asRelativePath(target);
      const answer = await vscode.window.showWarningMessage(
        `${name} を図の内容で作り直しますか？ 書いたコメントは消えます。`,
        { modal: true },
        '作り直す',
      );
      if (answer !== '作り直す') return;
    }
    if (result.xml !== source) await writeText(uri, result.xml);
    await this.setBase(target, result.text);
    await writeText(target, result.text);
    const doc = await vscode.workspace.openTextDocument(target);
    await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.Beside });
    const notes = [
      result.hidden > 0
        ? `ラベルのない図形など ${result.hidden} 個は、テキストに出していません`
        : '',
      result.pages > 1 ? `${result.pages} ページのうち、最初のページだけを扱います` : '',
    ].filter((n) => n !== '');
    if (notes.length > 0) vscode.window.showInformationMessage(`drawml: ${notes.join(' / ')}`);
  }

  private base(uri: vscode.Uri): string | undefined {
    return this.memory.get<string>(`base:${uri.toString()}`);
  }
  private async setBase(uri: vscode.Uri, text: string): Promise<void> {
    await this.memory.update(`base:${uri.toString()}`, text);
  }
}
