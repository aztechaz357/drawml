/** 図のファイル。Draw.io のデータを持つ SVG と PNG も含む。 */
export const DIAGRAM = /\.(drawio\.svg|drawio\.png|drawio|dio)$/i;
export const TEXT = /\.drawml$/i;

/**
 * テキストとそろえる図の拡張子。同じ名前の図がいくつもあれば、前のものを使う。
 * 画像は図から書き出したものであることが多いので、図そのものを先に見る。
 */
// @trace SPEC-PIC-005
export const DIAGRAMS = ['.drawio', '.dio', '.drawio.svg', '.drawio.png'] as const;
