import { readFileSync, writeFileSync } from 'node:fs';
import { drawSync, findApp } from '../app/draw';
import { t } from '../core/messages';
import { pictureOf } from '../core/picture';

export const BOM = '\uFEFF';
export const withoutBom = (text: string) => (text.startsWith(BOM) ? text.slice(1) : text);

const encodingOf = (file: string) => pictureOf(file)?.encoding ?? 'utf8';

/** ファイルの中身。なければ undefined。PNG は、1 バイトを 1 文字にしたもの。 */
export function read(file: string): string | undefined {
  try {
    return readFileSync(file, encodingOf(file));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw e;
  }
}

export const write = (file: string, raw: string) => writeFileSync(file, raw, encodingOf(file));

/** 図のファイルの中身 raw から、図のデータを取り出す。図のデータがない画像なら例外。 */
// @trace SPEC-PIC-001
export function xmlOf(file: string, raw: string): string {
  const picture = pictureOf(file);
  if (!picture) return withoutBom(raw);
  const xml = picture.read(raw);
  if (xml === undefined) throw new Error(t().noFigureIn(file));
  return xml;
}

/**
 * 図のデータを xml にした、ファイルの中身。
 * 見た目が変わるなら（isRedrawn）、画像の絵も描き直す。描き直せなければ例外にし、古い絵を残さない。
 */
// @trace SPEC-PIC-002
export function rawOf(file: string, raw: string, xml: string, isRedrawn = true): string {
  const picture = pictureOf(file);
  if (!picture) return raw.startsWith(BOM) ? BOM + xml : xml;
  if (!isRedrawn) return picture.write(raw, xml);
  return drawSync(picture, raw, xml, findApp(process.env.DRAWML_DRAWIO));
}
