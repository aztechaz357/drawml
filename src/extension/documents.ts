import * as vscode from 'vscode';
import { type LineEdit, lineEdits } from '../core/lines';
import { t } from '../core/messages';
import { exists } from './files';

/** 新しい内容のファイルを作る。あれば中身を差し替える。 */
export async function writeText(uri: vscode.Uri, text: string): Promise<void> {
  if (!(await exists(uri))) {
    await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(text));
    return;
  }
  const doc = await vscode.workspace.openTextDocument(uri);
  if (!(await rewrite(doc, doc.version, text))) throw new Error(cannotWrite(uri));
}

const cannotWrite = (uri: vscode.Uri) => t().cannotWrite(vscode.workspace.asRelativePath(uri));

/**
 * 変わった行だけを書き換えて保存する。開かれていれば、その画面にも反映される。
 * version の後に誰かが変えていたら、その変更を消さないように、何もせず false を返す。
 */
export async function rewrite(
  doc: vscode.TextDocument,
  version: number,
  text: string,
  save = true,
): Promise<boolean> {
  if (doc.version !== version) return false;
  const edit = new vscode.WorkspaceEdit();
  for (const e of lineEdits(doc.getText(), text)) edit.replace(doc.uri, ...replacement(doc, e));
  if (!(await vscode.workspace.applyEdit(edit))) return false;
  if (save) {
    if (!(await doc.save())) throw new Error(cannotWrite(doc.uri));
    lastWritten.set(doc.uri.toString(), plain(text));
  }
  return true;
}

/** この拡張機能が最後に書いた内容。 */
const lastWritten = new Map<string, string>();
/** 待っても追いつかなかったときの、ディスクの内容。同じ内容を二度は待たない。 */
const gaveUp = new Map<string, string>();

export const plain = (text: string) => text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');

/**
 * ファイルを開く。VS Code の外で保存された直後は、開いてある内容が古いので、追いつくのを待つ。
 *
 * 自分の保存と外での保存が重なると、VS Code は外での変更に気づかないままになる。
 * 開いてある内容が、自分が最後に書いたままなら、ディスクの方が新しいので読み直す。
 * isLatest が false なら、どちらが新しいか分からない。
 */
// @trace SPEC-VSC-006
export async function openLatest(
  uri: vscode.Uri,
): Promise<{ doc: vscode.TextDocument; isLatest: boolean }> {
  const key = uri.toString();
  const doc = await vscode.workspace.openTextDocument(uri);
  let disk = '';
  for (let i = 0; i < 40; i++) {
    if (doc.isDirty) return { doc, isLatest: true };
    disk = plain(new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)));
    if (disk === plain(doc.getText())) {
      gaveUp.delete(key);
      return { doc, isLatest: true };
    }
    if (disk === gaveUp.get(key)) return { doc, isLatest: false };
    await new Promise((r) => setTimeout(r, 50));
  }
  if (plain(doc.getText()) === lastWritten.get(key) && (await rewrite(doc, doc.version, disk))) {
    return { doc, isLatest: true };
  }
  gaveUp.set(key, disk);
  return { doc, isLatest: false };
}

/**
 * Draw.io の画面に、今の図を渡し直す。その間に図が変わったら false。
 *
 * 画面は、前回受け取った図との差だけを取り込む。画面での編集は「前回受け取った図」に入らないので、
 * そのままでは、画面で消した図形を足し直しても差がないとみなされ、画面に出ない。
 * 内容が同じままでは渡らないので、末尾に改行を足す。この改行は、続く書き込みで消える。
 */
// @trace SPEC-VSC-010
export async function refreshDrawio(doc: vscode.TextDocument): Promise<boolean> {
  const tabs = vscode.window.tabGroups.all.flatMap((g) => g.tabs);
  const isShown = tabs.some(
    ({ input }) =>
      input instanceof vscode.TabInputCustom && input.uri.toString() === doc.uri.toString(),
  );
  // 前回書いたままなら、画面の基準も最新
  if (!isShown || plain(doc.getText()) === lastWritten.get(doc.uri.toString())) return true;
  const edit = new vscode.WorkspaceEdit();
  edit.insert(doc.uri, doc.lineAt(doc.lineCount - 1).range.end, '\n');
  if (!(await vscode.workspace.applyEdit(edit))) return false;
  const { version } = doc;
  // 取り込みが重なると、画面が図を書き戻してしまうので、終わるのを待つ
  await new Promise((r) => setTimeout(r, 300));
  return doc.version === version;
}

/** 行の置き換えを、VS Code の範囲と文字列にする。 */
export function replacement(doc: vscode.TextDocument, edit: LineEdit): [vscode.Range, string] {
  const { start, end, lines } = edit;
  if (end < doc.lineCount) {
    return [new vscode.Range(start, 0, end, 0), lines.map((l) => `${l}\n`).join('')];
  }
  // 最後の行まで置き換えるときは、直前の行の終わりから
  const last = doc.lineAt(doc.lineCount - 1).range.end;
  if (start === 0) return [new vscode.Range(new vscode.Position(0, 0), last), lines.join('\n')];
  const from = doc.lineAt(start - 1).range.end;
  return [new vscode.Range(from, last), lines.map((l) => `\n${l}`).join('')];
}
