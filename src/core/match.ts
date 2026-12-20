import type { DiagramEdge } from './model';

export const samePair = (a: DiagramEdge, b: DiagramEdge) =>
  a.source === b.source && a.target === b.target;

/**
 * 矢印どうしを対応づける（from の番号 → to の番号）。
 * 両端が同じものを、ラベルと矢印が近い順に選ぶ。retarget なら、最後に片方の端だけが違うものも選ぶ。
 */
export function matchEdges(
  from: DiagramEdge[],
  to: DiagramEdge[],
  retarget = false,
): Map<number, number> {
  const matched = new Map<number, number>();
  const used = new Set<number>();
  const rules: ((a: DiagramEdge, b: DiagramEdge) => boolean)[] = [
    (a, b) => samePair(a, b) && a.label === b.label && a.arrow === b.arrow,
    (a, b) => samePair(a, b) && a.label === b.label,
    samePair,
  ];
  if (retarget) {
    rules.push(
      (a, b) =>
        (a.source === b.source || a.target === b.target) &&
        a.label === b.label &&
        a.arrow === b.arrow,
    );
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
