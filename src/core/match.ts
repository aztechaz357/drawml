import {
  COLUMN_OF,
  type DiagramEdge,
  drawnLabel,
  ENDS,
  type End,
  isJoint,
  LOOSE,
  sameEnds,
} from './model';

export const samePair = (a: DiagramEdge, b: DiagramEdge) =>
  a.source === b.source && a.target === b.target;
const sameEnd = (a: DiagramEdge, b: DiagramEdge, end: End) =>
  a[end] === b[end] && a[COLUMN_OF[end]] === b[COLUMN_OF[end]];
/** 両端が、表の列まで同じか。 */
export const samePlace = (a: DiagramEdge, b: DiagramEdge) =>
  ENDS.every((end) => sameEnd(a, b, end));

const sameLabel = (a: DiagramEdge, b: DiagramEdge) => drawnLabel(a) === drawnLabel(b);
const isSameKind = (a: DiagramEdge, b: DiagramEdge) => isJoint(a) === isJoint(b);
/** 要求と提供が入れ替わっただけの接続か。 */
const isSwapped = (a: DiagramEdge, b: DiagramEdge) =>
  isJoint(a) && isJoint(b) && a.source === b.target && a.target === b.source;

/** つながっていない端をつなぐか、つないだ端を外しただけなら、その端の数。ほかの違いがあれば 0。 */
function attached(a: DiagramEdge, b: DiagramEdge): number {
  const changed = (['source', 'target'] as const).filter((end) => a[end] !== b[end]);
  return changed.every((end) => a[end] === LOOSE || b[end] === LOOSE) ? changed.length : 0;
}
/** 片方の端が、同じ図形につながったままか。 */
const isAnchored = (a: DiagramEdge, b: DiagramEdge) =>
  (['source', 'target'] as const).some((end) => a[end] === b[end] && a[end] !== LOOSE);

/**
 * 矢印どうしを対応づける（from の番号 → to の番号）。
 * 両端が同じものを、つながる列、ラベルと矢印（端のラベルも含む）が近い順に選ぶ。retarget なら、最後に片方の端だけが違うものも選ぶ。
 * canonical で書き方をそろえてから渡す。
 */
export function matchEdges(
  from: DiagramEdge[],
  to: DiagramEdge[],
  retarget = false,
): Map<number, number> {
  const matched = new Map<number, number>();
  const used = new Set<number>();
  const rules: ((a: DiagramEdge, b: DiagramEdge) => boolean)[] = [
    (a, b) => samePlace(a, b) && sameLabel(a, b) && a.arrow === b.arrow && sameEnds(a, b),
    (a, b) => samePlace(a, b) && sameLabel(a, b) && a.arrow === b.arrow,
    (a, b) => samePlace(a, b) && sameLabel(a, b) && isSameKind(a, b),
    // 同じ表の間に線が何本もあるときは、列が変わった線をラベルで見分ける
    (a, b) => samePair(a, b) && a.label !== '' && sameLabel(a, b) && a.arrow === b.arrow,
    (a, b) => samePlace(a, b) && isSameKind(a, b),
    (a, b) => samePair(a, b) && sameLabel(a, b) && a.arrow === b.arrow && sameEnds(a, b),
    (a, b) => samePair(a, b) && sameLabel(a, b) && a.arrow === b.arrow,
    (a, b) => samePair(a, b) && sameLabel(a, b) && isSameKind(a, b),
    (a, b) => samePair(a, b) && isSameKind(a, b),
    (a, b) => isSwapped(a, b) && sameLabel(a, b),
    isSwapped,
    (a, b) => samePair(a, b) && sameLabel(a, b),
    samePair,
  ];
  if (retarget) {
    const isSameMark = (a: DiagramEdge, b: DiagramEdge) => sameLabel(a, b) && a.arrow === b.arrow;
    rules.push(
      (a, b) => attached(a, b) === 1 && isSameMark(a, b),
      (a, b) => ENDS.some((end) => sameEnd(a, b, end)) && isSameMark(a, b),
      (a, b) => (a.source === b.source || a.target === b.target) && isSameMark(a, b),
      (a, b) => attached(a, b) === 2 && isSameMark(a, b),
      // つなぐのと同時に、ラベルや矢印も変えた
      (a, b) => attached(a, b) === 1 && isAnchored(a, b) && isSameKind(a, b),
    );
  }
  const take = (i: number, j: number) => {
    matched.set(i, j);
    used.add(j);
  };
  for (const [i, j] of swappedInPlace(from, to)) take(i, j);
  // 内容が同じ線が並んでいても、書き換えた行を取り違えないように、前と後ろの変わっていない行を先に決める
  // @trace SPEC-PAT-044
  const isSame = (i: number, j: number) => {
    const [a, b] = [from[i], to[j]];
    return (
      a !== undefined &&
      b !== undefined &&
      !matched.has(i) &&
      !used.has(j) &&
      samePlace(a, b) &&
      a.label === b.label &&
      a.arrow === b.arrow &&
      sameEnds(a, b)
    );
  };
  for (let i = 0; isSame(i, i); i++) take(i, i);
  for (let n = 1; isSame(from.length - n, to.length - n); n++) take(from.length - n, to.length - n);
  for (const rule of rules) {
    from.forEach((a, i) => {
      if (matched.has(i)) return;
      const j = to.findIndex((b, k) => !used.has(k) && rule(a, b));
      if (j < 0) return;
      matched.set(i, j);
      used.add(j);
    });
  }
  return matched;
}

/**
 * 同じ 2 つの図形を結ぶ接続が複数あり、向きだけが変わったときの対応。
 * どれの向きを変えたかは内容から分からないので、並んでいる順に対応させる。
 */
// @trace SPEC-PAT-023
function swappedInPlace(from: DiagramEdge[], to: DiagramEdge[]): [number, number][] {
  const grouped = (edges: DiagramEdge[]) => {
    const found = new Map<string, number[]>();
    edges.forEach((e, i) => {
      if (!isJoint(e)) return;
      const key = JSON.stringify([...[e.source, e.target].sort(), e.label]);
      found.set(key, [...(found.get(key) ?? []), i]);
    });
    return found;
  };
  const others = grouped(to);
  return [...grouped(from)].flatMap(([key, a]): [number, number][] => {
    const b = others.get(key) ?? [];
    const requirer = from[a[0] as number]?.source;
    const inFrom = a.filter((i) => from[i]?.source === requirer).length;
    const inTo = b.filter((j) => to[j]?.source === requirer).length;
    // 向きの内訳が同じなら、行を並べ替えただけ
    if (a.length !== b.length || inFrom === inTo) return [];
    return a.map((i, k) => [i, b[k] as number]);
  });
}
