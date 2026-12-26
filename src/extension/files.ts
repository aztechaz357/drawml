import * as vscode from 'vscode';
import { DIAGRAMS } from '../core/files';

/** 同じ場所にある、拡張子だけが違うファイル。 */
export function sibling(uri: vscode.Uri, extension: string): vscode.Uri {
  const path = uri.path.replace(/\.(drawml|drawio\.svg|drawio\.png|drawio|dio)$/i, extension);
  return uri.with({ path });
}

export async function exists(uri: vscode.Uri): Promise<boolean> {
  return vscode.workspace.fs.stat(uri).then(
    () => true,
    () => false,
  );
}

/** テキストとそろえる図。まだなければ、作るときの名前。 */
export async function diagramOf(text: vscode.Uri): Promise<vscode.Uri> {
  const all = DIAGRAMS.map((extension) => sibling(text, extension));
  for (const uri of all) if (await exists(uri)) return uri;
  return all[0] as vscode.Uri;
}
