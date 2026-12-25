import { diffChars, type Hunk, WORD } from './differ';
import { BLOCK, decode, labelToText, TOKENS, textToHtml } from './html';

/** HTML の部品。タグ 1 つか、文字 1 つ。 */
interface Item {
  raw: string;
  /** タグなら、その名前。 */
  tag?: string;
  /** 外側から順の、この部品を囲むタグ。タグ自身は含まない。 */
  around: Item[];
  /** 始まりのタグなら、対になる終わりのタグ。 */
  close?: Item;
  /** 取り除くか。 */
  isGone: boolean;
  /** この部品の直前に入れる HTML。 */
  before: string;
}

/** 表示される文字 1 つ。改行なら、item は改行のもとになった部品。 */
interface Char {
  text: string;
  item: Item;
}

const VOID = /^(br|hr|img|wbr)$/;
/** 文字の見た目だけを変えるタグ。ほかは、行や表などの形を作る。 */
const INLINE = /^(a|b|big|code|em|font|i|s|small|span|strike|strong|sub|sup|u)$/;
/** 英数字の単語の途中か。 */
const isWord = (c: string | undefined) => c !== undefined && WORD.test(c);
const isBreak = (item: Item) =>
  item.tag !== undefined && (item.tag === 'br' || BLOCK.test(item.raw));

/**
 * HTML のラベルを、変わった文字のところだけ差し替えて text にする。
 *
 * isLost は、どの装飾を付けるか決められず、変えたところの装飾を外したとき。
 * 形を保ったまま差し替えられなければ undefined。
 */
// @trace SPEC-PAT-041
export function editHtml(
  old: string,
  text: string,
): { value: string; isLost: boolean } | undefined {
  const parsed = parse(old);
  if (!parsed) return undefined;
  const items = flatten(parsed) ?? parsed;
  const chars = read(items);
  if (chars.map((c) => c.text).join('') !== labelToText(old, true)) return undefined;
  const shared = sharedTags(chars);
  let isLost = false;
  for (const hunk of diffChars(
    chars.map((c) => c.text),
    [...text],
  )) {
    const result = apply(items, chars, intoSection(items, chars, hunk), shared);
    if (!result) return undefined;
    isLost ||= result.isLost;
  }
  removeEmptied(items);
  const value = items.map((i) => i.before + (i.isGone ? '' : i.raw)).join('');
  // 行のつながりが崩れたら、使わない
  if (labelToText(value, true) !== labelToText(textToHtml(text), true)) return undefined;
  return { value, isLost };
}

/** 部品に分ける。最後には、終わりを表す空の部品を置く。タグの対応が崩れていれば undefined。 */
function parse(html: string): Item[] | undefined {
  const items: Item[] = [];
  const open: Item[] = [];
  const add = (raw: string, tag?: string): Item => {
    const item: Item = { raw, around: [...open], isGone: false, before: '' };
    if (tag) item.tag = tag;
    items.push(item);
    return item;
  };
  if (html.includes('<!')) return undefined;
  for (const token of html.match(TOKENS) ?? []) {
    const [, slash, name] = /^<(\/?)([a-z][a-z0-9]*)/i.exec(token) ?? [];
    const tag = name?.toLowerCase();
    if (tag === undefined) {
      for (const [raw] of token.matchAll(/&(?:#x[0-9a-f]+|#\d+|[a-z]+);|[ \t\r\n]+|[\s\S]/giu)) {
        add(raw);
      }
    } else if (VOID.test(tag)) {
      if (slash) return undefined;
      add(token, tag);
    } else if (slash) {
      const start = open.pop();
      if (start?.tag !== tag) return undefined;
      start.close = add(token, tag);
    } else {
      if (token.endsWith('/>')) return undefined;
      open.push(add(token, tag));
    }
  }
  if (open.length > 0) return undefined;
  add('');
  return items;
}

/** 表示される文字を、labelToText と同じ決まりで読む。 */
function read(items: Item[]): Char[] {
  const chars: Char[] = [];
  let pending: Item | undefined;
  let run: Item[] = [];
  const flush = () => {
    const texts = run.map((item) => ({
      item,
      text: decode(item.raw.replace(/^[ \t\r\n]+$/, ' ')),
    }));
    run = [];
    if (texts.length === 0) return;
    if (pending && texts.every(({ text }) => text.trim() === '')) return;
    if (pending) chars.push({ text: '\n', item: pending });
    pending = undefined;
    for (const { item, text } of texts) {
      for (const c of text) chars.push({ text: c, item });
    }
  };
  for (const item of items) {
    if (item.tag === undefined && item.raw !== '') {
      run.push(item);
      continue;
    }
    flush();
    if (item.tag === 'br') {
      if (pending) chars.push({ text: '\n', item: pending });
      pending = item;
    } else if (isBreak(item) && chars.length > 0) pending = pending?.tag === 'br' ? pending : item;
  }
  const isBlank = (c: Char | undefined) => c !== undefined && c.text.trim() === '';
  while (isBlank(chars[0])) chars.shift();
  while (isBlank(chars.at(-1))) chars.pop();
  return chars;
}

/** Draw.io が改行のたびに作る、飾りのない <div> を <br> に直す。見た目は変わらず、行をつなげられる。 */
function flatten(items: Item[]): Item[] | undefined {
  const isPlain = (i: Item) => /^<\/?div>$/i.test(i.raw);
  if (!items.some(isPlain) || items.some((i) => isBreak(i) && i.tag !== 'br' && !isPlain(i))) {
    return undefined;
  }
  const breaks = new Set(read(items).flatMap(({ text, item }) => (text === '\n' ? [item] : [])));
  const html = items.map((i) => (isPlain(i) ? (breaks.has(i) ? '<br>' : '') : i.raw)).join('');
  return parse(html);
}

const lookOf = (item: Item) => item.around.filter((t) => INLINE.test(t.tag ?? ''));
const shapeOf = (item: Item) => item.around.filter((t) => !INLINE.test(t.tag ?? ''));
const isSameLook = (a: Item, b: Item) =>
  lookOf(a)
    .map((t) => t.raw)
    .join('') ===
  lookOf(b)
    .map((t) => t.raw)
    .join('');
const isSameShape = (a: Item, b: Item) => {
  const [p, q] = [shapeOf(a), shapeOf(b)];
  return p.length === q.length && p.every((t, i) => t === q[i]);
};

/** どの文字にも付いている装飾。ラベル全体の装飾なので、足した文字にも付ける。 */
function sharedTags(chars: Char[]): string[] {
  const looks = chars
    .filter((c) => c.text.trim() !== '')
    .map((c) => new Set(lookOf(c.item).map((t) => t.raw)));
  return [...(looks[0] ?? [])].filter((raw) => looks.every((l) => l.has(raw)));
}

/**
 * 区切り線のすぐ下に足した行は、線の上の欄の最後に足したのと見分けられない。
 * 最初の欄（名前）の下でなければ、上の欄の続きとみなす。
 */
function intoSection(items: Item[], chars: Char[], hunk: Hunk): Hunk {
  const { start, end, text } = hunk;
  const [above, right] = [chars[start - 2], chars[start]];
  if (start !== end || text.at(-1) !== '\n' || chars[start - 1]?.text !== '\n') return hunk;
  if (!above || !right) return hunk;
  const rules = items.flatMap((item, i) => (item.tag === 'hr' ? [i] : []));
  const [from, to] = [items.indexOf(above.item), items.indexOf(right.item)];
  if (!rules.some((i) => from < i && i < to) || !rules.some((i) => i < from)) return hunk;
  return { start: start - 1, end: start - 1, text: ['\n', ...text.slice(0, -1)] };
}

/** 1 か所を差し替える。元の形に収まらなければ undefined。 */
function apply(
  items: Item[],
  chars: Char[],
  { start, end, text }: Hunk,
  shared: string[],
): { isLost: boolean } | undefined {
  const old = chars.slice(start, end);
  for (const { text: c, item } of old) if (c !== '\n' || item.tag === 'br') item.isGone = true;
  if (text.length === 0) return { isLost: false };
  const html = textToHtml(text.join(''));

  const letters = old.filter((c) => c.text.trim() !== '');
  const [first] = letters;
  if (first) {
    if (!letters.every((c) => isSameShape(c.item, first.item))) return undefined;
    if (letters.every((c) => isSameLook(c.item, first.item))) {
      // 空白だけが装飾の外にあっても、文字の装飾に合わせる
      first.item.before += html;
      return { isLost: false };
    }
  }

  const [left, right] = [chars[start - 1], chars[end]];
  if (letters.length === 0) {
    // 単語の続きなら、その単語の装飾に合わせる
    if (left && isWord(left.text) && isWord(text[0])) {
      (items[items.indexOf(left.item) + 1] as Item).before += html;
      return { isLost: false };
    }
    if (right && isWord(right.text) && isWord(text.at(-1))) {
      right.item.before += html;
      return { isLost: false };
    }
  }
  const spot = plainest(items, gapsBetween(items, left, old[0] ?? right, right), shared);
  if (!spot) return undefined;
  spot.before += html;
  return { isLost: letters.length > 0 };
}

/** 同じ行の中で、文字を入れられるところ。その直前に入れる部品で表す。 */
function gapsBetween(
  items: Item[],
  left: Char | undefined,
  next: Char | undefined,
  right: Char | undefined,
): Item[] {
  let from: number;
  if (left && left.text !== '\n') from = items.indexOf(left.item) + 1;
  else {
    from = next ? items.indexOf(next.item) : items.length - 1;
    while (from > 0 && !isBreak(items[from - 1] as Item)) from--;
  }
  const gaps: Item[] = [];
  for (const item of items.slice(from)) {
    gaps.push(item);
    if (item === right?.item || (isBreak(item) && !item.isGone)) break;
  }
  return gaps;
}

/** いちばん装飾の少ないところ。ラベル全体の装飾の外には出ない。 */
function plainest(items: Item[], gaps: Item[], shared: string[]): Item | undefined {
  /** その部品の直前にいるときに、囲んでいる装飾。終わりのタグの前は、まだその中。 */
  const lookBefore = (item: Item) => {
    const opener = items.find((i) => i.close === item);
    return [...lookOf(item), ...(opener && INLINE.test(opener.tag ?? '') ? [opener] : [])];
  };
  const inside = gaps
    .map((item) => ({ item, look: lookBefore(item).map((t) => t.raw) }))
    .filter(({ look }) => shared.every((raw) => look.includes(raw)));
  inside.sort((a, b) => a.look.length - b.look.length);
  return inside[0]?.item;
}

/** 中の文字がすべてなくなったタグを取り除く。表のセルなど、形を作るものは残す。 */
function removeEmptied(items: Item[]): void {
  for (const open of items) {
    if (!open.close || /^(table|tbody|thead|tr|td|th)$/.test(open.tag ?? '')) continue;
    const inside = items.slice(items.indexOf(open) + 1, items.indexOf(open.close));
    const isContent = (i: Item) => i.tag === undefined || VOID.test(i.tag);
    const isEmptied =
      inside.some((i) => i.isGone) &&
      inside.every((i) => i.before === '' && (i.isGone || !isContent(i))) &&
      open.close.before === '';
    if (isEmptied) {
      open.isGone = true;
      open.close.isGone = true;
    }
  }
}
