/** start 行目から end 行目の前まで（0 から）を、lines に置き換える。 */
export interface LineEdit {
  start: number;
  end: number;
  lines: string[];
}

/** 変わった行だけの置き換えを作る。触らない行のカーソルや折りたたみを保つため。 */
export function lineEdits(from: string, to: string): LineEdit[] {
  const a = from.split(/\r?\n/);
  const b = to.split(/\r?\n/);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < Math.min(a.length, b.length) - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  ) {
    tail++;
  }
  const [endA, endB] = [a.length - tail, b.length - tail];
  // 大きすぎるときは、間をまとめて置き換える
  if ((endA - head) * (endB - head) > 4_000_000) {
    return [{ start: head, end: endA, lines: b.slice(head, endB) }];
  }

  // common[i][j] = a の i 行目以降と b の j 行目以降の、共通する行の数
  const common = Array.from({ length: endA - head + 1 }, () => new Uint32Array(endB - head + 1));
  const at = (i: number, j: number) => common[i - head]?.[j - head] ?? 0;
  for (let i = endA - 1; i >= head; i--) {
    for (let j = endB - 1; j >= head; j--) {
      const row = common[i - head] as Uint32Array;
      row[j - head] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const edits: LineEdit[] = [];
  let [i, j] = [head, head];
  let open: LineEdit | undefined;
  while (i < endA || j < endB) {
    if (i < endA && j < endB && a[i] === b[j]) {
      open = undefined;
      i++;
      j++;
      continue;
    }
    if (!open) {
      open = { start: i, end: i, lines: [] };
      edits.push(open);
    }
    if (j >= endB || (i < endA && at(i + 1, j) >= at(i, j + 1))) open.end = ++i;
    else open.lines.push(b[j++] as string);
  }
  return edits;
}
