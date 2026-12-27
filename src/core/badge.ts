// DFD の外部実体（External Entity）の左上に付く、番号の欄
import type { Cell, DrawioFile } from './drawio';
import { labelToText } from './label';
import { shapeOf, styleValue } from './style';

const STYLE =
  'autosize=1;part=1;resizable=0;strokeColor=inherit;fillColor=inherit;gradientColor=inherit;';
/** パレットから置いたときの、書き換える前の番号。 */
const PLACEHOLDER = 'Id';

const isEntity = (cell: Cell | undefined) =>
  cell?.isVertex === true && shapeOf(cell.style) === 'dfd.external';

/** 外部実体の番号の欄か。本体と 1 つの図形として扱い、テキストには出さない。 */
// @trace SPEC-EXT-024
export const isBadge = (file: DrawioFile, cell: Cell): boolean =>
  cell.isVertex &&
  cell.isRelative &&
  styleValue(cell.style, 'part') === '1' &&
  isEntity(file.cells.get(cell.ref('parent') ?? ''));

/** 人が番号を書いていない欄か。 */
export const isBlankBadge = (file: DrawioFile, cell: Cell): boolean =>
  isBadge(file, cell) && ['', PLACEHOLDER].includes(labelToText(cell.label, cell.isHtml));

export const badgesOf = (file: DrawioFile, cell: Cell): Cell[] =>
  isEntity(cell) ? file.children(cell.id).filter((c) => isBadge(file, c)) : [];

/** パレットから置いたときと同じ番号の欄を付ける。 */
// @trace SPEC-PAT-051
export function addBadge(file: DrawioFile, cell: Cell, reserved: { has(id: string): boolean }) {
  let n = 1;
  while (file.cells.has(`${cell.id}-part-${n}`) || reserved.has(`${cell.id}-part-${n}`)) n++;
  const size = { width: 20, height: 20 };
  file.addPinned(`${cell.id}-part-${n}`, PLACEHOLDER, STYLE, cell.id, size, { x: 15, y: 15 });
}
