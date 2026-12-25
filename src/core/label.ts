import { labelToText, textToHtml } from './html';
import { editHtml } from './rich';

export { labelToText };

/** クラスの行の、続いた空白を 1 つにする。桁をそろえて書いても、図の行と同じとみなすため。 */
export const tidy = (text: string) => text.replace(/[^\S\n]+/g, ' ').trim();

/** ラベルの文字を差し替える。装飾は、変えていないところに残す。付けるところが決められずに外したら知らせる。 */
// @trace SPEC-PAT-017 SPEC-PAT-041
export function replaceLabel(
  old: string,
  text: string,
  html: boolean,
): { value: string; lostFormat: boolean } {
  if (!html) return { value: text, lostFormat: false };
  const whole = /^((?:<[a-z][^>]*>)+)[^<]+((?:<\/[a-z][^>]*>)+)$/i.exec(old);
  if (whole) return { value: `${whole[1]}${textToHtml(text)}${whole[2]}`, lostFormat: false };
  const hasFormat = /<(b|i|u|s|strong|em|font|span|sub|sup|h[1-6]|a|img|table|hr|p)\b/i.test(old);
  const edited = hasFormat && text !== '' ? editHtml(old, text) : undefined;
  if (edited) return { value: edited.value, lostFormat: edited.isLost };
  return { value: textToHtml(text), lostFormat: hasFormat };
}
