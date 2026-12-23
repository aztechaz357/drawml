import type { Uri } from 'vscode';

export const DIAGRAM = /\.(drawio|dio)$/i;

/** 同じ場所にある、拡張子だけが違うファイル。 */
export function sibling(uri: Uri, extension: string): Uri {
  return uri.with({ path: uri.path.replace(/\.(drawml|drawio|dio)$/i, extension) });
}
