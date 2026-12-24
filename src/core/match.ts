import { type DiagramEdge, drawnLabel, isJoint, sameEnds } from './model';

export const samePair = (a: DiagramEdge, b: DiagramEdge) =>
  a.source === b.source && a.target === b.target;

const sameLabel = (a: DiagramEdge, b: DiagramEdge) => drawnLabel(a) === drawnLabel(b);
const isSameKind = (a: DiagramEdge, b: DiagramEdge) => isJoint(a) === isJoint(b);
/** 要求と提供が入れ替わっただけの接続か。 */
const isSwapped = (a: DiagramEdge, b: DiagramEdge) =>
  isJoint(a) && isJoint(b) && a.source === b.target && a.target === b.source;

/**
 * 矢印どうしを対応づける（from の番号 → to の番号）。
 * 両端が同じものを、ラベルと矢印（端のラベルも含む）が近い順に選ぶ。retarget なら、最後に片方の端だけが違うものも選ぶ。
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
    rules.push(
      (a, b) =>
        (a.source === b.source || a.target === b.target) && sameLabel(a, b) && a.arrow === b.arrow,
    );
  }
  for (const [i, j] of swappedInPlace(from, to)) {
    matched.set(i, j);
    used.add(j);
  }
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
