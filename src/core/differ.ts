/** 前の文字の start から end までを、text に変える。 */
export interface Hunk {
  start: number;
  end: number;
  text: string[];
}

/** これより短い一致は、偶然とみなす。 */
const MIN_ANCHOR = 3;
/** 長い文章どうしで時間をかけすぎない。 */
const MAX_CELLS = 1_000_000;

/** 英数字の単語を作る文字。 */
export const WORD = /[\w\u00C0-\u024F]/;

/** 変わったところを、前から順に返す。文字は 1 つずつに分けて渡す。 */
export function diffChars(old: string[], next: string[]): Hunk[] {
  const [from, to] = [wordsOf(old), wordsOf(next)];
  const starts = [0];
  for (const word of from) starts.push((starts.at(-1) as number) + [...word].length);
  return between(from, to, 0).map(({ start, end, text }) => {
    const hunk = {
      start: starts[start] as number,
      end: starts[end] as number,
      text: [...text.join('')],
    };
    return alignToLine(old, trim(old, hunk));
  });
}

/** 英数字は単語ごとに、ほかは 1 文字ごとにまとめる。数や単語の一部だけを、同じとみなさないため。 */
function wordsOf(chars: string[]): string[] {
  const words: string[] = [];
  chars.forEach((c, i) => {
    if (i > 0 && WORD.test(c) && WORD.test(chars[i - 1] as string)) words.push(words.pop() + c);
    else words.push(c);
  });
  return words;
}

/** 単語に文字を足すか消すだけの変更なら、その文字だけの変更にする。 */
function trim(old: string[], hunk: Hunk): Hunk {
  const { text } = hunk;
  const part = old.slice(hunk.start, hunk.end);
  let head = 0;
  while (head < part.length && head < text.length && part[head] === text[head]) head++;
  let tail = 0;
  const rest = Math.min(part.length, text.length) - head;
  while (tail < rest && part.at(-1 - tail) === text.at(-1 - tail)) tail++;
  if (head + tail < Math.min(part.length, text.length)) return hunk;
  return {
    start: hunk.start + head,
    end: hunk.end - tail,
    text: text.slice(head, text.length - tail),
  };
}

/** 足すだけか消すだけなら、同じ結果になる範囲で前にずらし、行の頭にそろえる。 */
function alignToLine(old: string[], hunk: Hunk): Hunk {
  const { start, end, text } = hunk;
  if (start !== end && text.length > 0) return hunk;
  const part = start === end ? [...text] : old.slice(start, end);
  if (!part.includes('\n')) return hunk;
  for (let at = start; ; at--) {
    if (part.at(-1) === '\n' && (at === 0 || old[at - 1] === '\n')) {
      return start === end
        ? { start: at, end: at, text: part }
        : { ...hunk, start: at, end: at + end - start };
    }
    if (at === 0 || old[at - 1] !== part.at(-1)) return hunk;
    part.unshift(part.pop() as string);
  }
}

function between(old: string[], next: string[], at: number): Hunk[] {
  let head = 0;
  while (head < old.length && head < next.length && old[head] === next[head]) head++;
  let tail = 0;
  const rest = Math.min(old.length, next.length) - head;
  while (tail < rest && old.at(-1 - tail) === next.at(-1 - tail)) tail++;
  const [a, b] = [old.slice(head, old.length - tail), next.slice(head, next.length - tail)];
  const start = at + head;
  if (a.length === 0 && b.length === 0) return [];
  const anchor = longestCommon(a, b);
  if (anchor) {
    const { i, j, length } = anchor;
    return [
      ...between(a.slice(0, i), b.slice(0, j), start),
      ...between(a.slice(i + length), b.slice(j + length), start + i + length),
    ];
  }
  // 行の数が同じなら、行ごとの変更とみなす
  const [from, to] = [linesOf(a), linesOf(b)];
  if (from.length > 1 && from.length === to.length) {
    let offset = start;
    return from.flatMap((line, n) => {
      const found = between(line, to[n] as string[], offset);
      offset += line.length + 1;
      return found;
    });
  }
  return [{ start, end: start + a.length, text: b }];
}

/** どちらにも 1 度だけ出てくる、いちばん長い一致。 */
function longestCommon(
  a: string[],
  b: string[],
): { i: number; j: number; length: number } | undefined {
  if (a.length * b.length > MAX_CELLS) return undefined;
  let best = { i: 0, j: 0, length: 0 };
  let size = 0;
  const weights = [0];
  for (const word of a) weights.push((weights.at(-1) as number) + word.length);
  let row = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const now = new Array<number>(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j++) {
      if (a[i - 1] !== b[j - 1]) continue;
      const length = (row[j - 1] as number) + 1;
      now[j] = length;
      const weight = (weights[i] as number) - (weights[i - length] as number);
      if (weight <= size) continue;
      size = weight;
      best = { i: i - length, j: j - length, length };
    }
    row = now;
  }
  const found = a.slice(best.i, best.i + best.length).join('');
  const isOnce = (list: string[]) => {
    const whole = list.join('');
    return whole.indexOf(found) === whole.lastIndexOf(found);
  };
  const isMeaningful = size >= MIN_ANCHOR && /[\p{L}\p{N}]/u.test(found);
  return isMeaningful && isOnce(a) && isOnce(b) ? best : undefined;
}

function linesOf(chars: string[]): string[][] {
  const lines: string[][] = [[]];
  for (const c of chars) {
    if (c === '\n') lines.push([]);
    else (lines.at(-1) as string[]).push(c);
  }
  return lines;
}
