const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};
const BLOCK = /^<\/?(div|p|li|ul|ol|h[1-6]|tr|table|hr|blockquote)\b/i;

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (!name.startsWith('#')) return ENTITIES[name.toLowerCase()] ?? whole;
    const hex = /^#x/i.test(name);
    const code = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

/** Draw.io のラベルを、改行を残した文字だけにする。 */
// @trace SPEC-EXT-002
export function labelToText(value: string, html: boolean): string {
  if (!html) return value;
  let out = '';
  let breakBefore = false;
  for (const token of value.match(/<\/?[a-z][^>]*>|[^<]+|</gi) ?? []) {
    if (/^<br\b/i.test(token)) {
      if (breakBefore) out += '\n';
      breakBefore = true;
    } else if (BLOCK.test(token)) {
      if (out !== '') breakBefore = true;
    } else if (!/^<\/?[a-z]/i.test(token)) {
      const text = decode(token.replace(/[ \t\r\n]+/g, ' '));
      if (breakBefore && text.trim() === '') continue;
      if (breakBefore) out += '\n';
      breakBefore = false;
      out += text;
    }
  }
  return out.trim();
}

/** クラスの行の、続いた空白を 1 つにする。桁をそろえて書いても、図の行と同じとみなすため。 */
export const tidy = (text: string) => text.replace(/[^\S\n]+/g, ' ').trim();

function textToHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br>');
}

/** ラベルの文字を差し替える。全体にかかる装飾は残し、一部だけの装飾は失ったと知らせる。 */
// @trace SPEC-PAT-017
export function replaceLabel(
  old: string,
  text: string,
  html: boolean,
): { value: string; lostFormat: boolean } {
  if (!html) return { value: text, lostFormat: false };
  const whole = /^((?:<[a-z][^>]*>)+)[^<]+((?:<\/[a-z][^>]*>)+)$/i.exec(old);
  if (whole) return { value: `${whole[1]}${textToHtml(text)}${whole[2]}`, lostFormat: false };
  const lostFormat = /<(b|i|u|s|strong|em|font|span|sub|sup|h[1-6]|a|img|table)\b/i.test(old);
  return { value: textToHtml(text), lostFormat };
}
