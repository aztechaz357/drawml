import { type Cell, DrawioFile } from './drawio';
import { readDiagram } from './extract';
import { Joint, writtenBalls } from './joint';
import { matchEdges } from './match';
import { canonical } from './model';
import { pairPages } from './pages';
import { parse } from './parser';
import { bodyOf } from './sections';
import { writtenGroups } from './sysml';

/** テキストの行と、図の図形か線の対応。行は 0 から。 */
export interface Link {
  line: number;
  /** 要求・クラス・表なら、閉じる行。 */
  lastLine: number;
  /** 図の何番目のページか（0 から）。 */
  page: number;
  /** 定義か矢印の行か。そうでなければ、グループの中の id だけの行か、グループを閉じる行。 */
  isDefinition: boolean;
  /** 図で目立たせるもの。 */
  shown: string[];
  /** 部品や線の上のラベルも含めた、図で選ばれうるものすべて。 */
  cells: string[];
}

/** 図とテキストの対応を調べる。保存前や書き間違いのあるテキストでも、分かるところだけを返す。 */
// @trace SPEC-VSC-017 SPEC-VSC-018
export function findLinks(source: string, text: string): Link[] {
  return pairPages(source, text).flatMap(({ page, file, section }) =>
    linksIn(DrawioFile.parse(file), bodyOf(section)).map((link) => ({
      ...link,
      page,
      line: link.line + section.start,
      lastLine: link.lastLine + section.start,
    })),
  );
}

function linksIn(file: DrawioFile, text: string): Omit<Link, 'page'>[] {
  const { diagram, places } = parse(text);
  const {
    diagram: figure,
    wires,
    cards,
  } = readDiagram(
    file,
    diagram.nodes.map((n) => n.id),
    writtenBalls(file, diagram),
    writtenGroups(diagram),
  );
  const nodes = new Set(figure.nodes.map((n) => n.id));
  const wireOf = matchEdges(diagram.edges.map(canonical), figure.edges);
  const idsOf = (cells: Cell[]) => cells.map((c) => c.id);
  return places.flatMap(({ id, edge, ...place }) => {
    if (id !== undefined) {
      if (!nodes.has(id)) return [];
      return [{ ...place, shown: [id], cells: [id, ...idsOf(cards.get(id)?.parts ?? [])] }];
    }
    const wire = wires[wireOf.get(edge ?? -1) ?? -1];
    if (!wire) return [];
    const parts = wire instanceof Joint ? wire.cells : [wire];
    const labels = parts.flatMap((c) => file.children(c.id));
    return [{ ...place, shown: idsOf(parts), cells: idsOf([...parts, ...labels]) }];
  });
}

/** 選んだ行（start から end まで）にあるものを、図のページごとに返す。 */
export function cellsAt(
  links: Link[],
  selected: { start: number; end: number }[],
): { page: number; ids: string[] }[] {
  const pages = new Map<number, Set<string>>();
  for (const { line, lastLine, page, shown } of links) {
    if (!selected.some(({ start, end }) => line <= end && start <= lastLine)) continue;
    const ids = pages.get(page) ?? new Set();
    for (const id of shown) ids.add(id);
    pages.set(page, ids);
  }
  return [...pages].map(([page, ids]) => ({ page, ids: [...ids] }));
}

/** 図で選んだものの、テキストでの行。書いてある順。 */
export function linesOf(
  links: Link[],
  page: number,
  ids: string[],
): { line: number; lastLine: number }[] {
  return links
    .filter((l) => l.isDefinition && l.page === page && l.cells.some((id) => ids.includes(id)))
    .map(({ line, lastLine }) => ({ line, lastLine }));
}
