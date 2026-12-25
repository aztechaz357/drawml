const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};
/** 前後で行が変わるタグ。 */
export const BLOCK = /^<\/?(div|p|li|ul|ol|h[1-6]|tr|table|hr|blockquote)\b/i;
/** タグと、その間の文字。 */
export const TOKENS = /<\/?[a-z][^>]*>|[^<]+|</gi;

export function decode(text: string): string {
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
  for (const token of value.match(TOKENS) ?? []) {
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

export function textToHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br>');
}
