import { DrawioFile, EMPTY } from './drawio';
import { friendlyIds, readDiagram } from './extract';
import { escapeLabel, fillMark, formatEdge } from './formatter';
import { writtenBalls } from './joint';
import { matchEdges } from './match';
import { type Part, t } from './messages';
import {
  COLLAPSED,
  canonical,
  type Diagram,
  type DiagramEdge,
  type DiagramNode,
  END_LABELS,
  endText,
} from './model';
import { pageNames, pairPages } from './pages';
import { type Place, parse } from './parser';
import { bodyOf, splitText } from './sections';
import { writtenGroups } from './sysml';

/** テキストと図の違い 1 つ。 */
export interface Difference {
  /** テキストの行（1 から）。図にだけあるものなら undefined。 */
  line: number | undefined;
  message: string;
}

/**
 * 前回のテキストを使わずに、テキストと図の構造とラベルを比べる。どちらが新しいかは決めない。
 *
 * 位置・線の色・コメント・空白・書く順は比べない。見出しのないテキストは、最初のページだけを比べる。
 * text に書き間違いがあってはならない。
 */
// @trace SPEC-CLI-008
export function compareBook(source: string, text: string): Difference[] {
  const { sections } = splitText(text);
  const names = source.trim() === '' ? [] : pageNames(source);
  const pairs = pairPages(source, text);
  const isPaged = sections[0]?.name !== undefined;
  const found = sections.flatMap((section): Difference[] => {
    const { name } = section;
    const pair = pairs.find((p) => p.section.start === section.start);
    if (!pair && name !== undefined) {
      return [{ line: section.start, message: t().onlyInText(t().pageOf(name)) }];
    }
    const drawn = names[pair?.page ?? 0] ?? '';
    const inside = comparePage(DrawioFile.parse(pair?.file ?? EMPTY), bodyOf(section)).map((d) => ({
      line: d.line === undefined ? undefined : d.line + section.start,
      message: isPaged ? `${name}: ${d.message}` : d.message,
    }));
    if (name === undefined || name.trim() === drawn.trim()) return inside;
    return [{ line: section.start, message: t().differentPageName(name, drawn) }, ...inside];
  });
  if (!isPaged) return found;
  const paired = new Set(pairs.map((p) => p.page));
  const rest = names.filter((_, i) => !paired.has(i));
  const order = pairs.sort((a, b) => a.section.start - b.section.start).map((p) => p.page);
  const isSorted = order.every((page, i) => i === 0 || (order[i - 1] as number) < page);
  return [
    ...found,
    ...rest.map((name) => ({ line: undefined, message: t().onlyInDiagram(t().pageOf(name)) })),
    ...(isSorted ? [] : [{ line: undefined, message: t().differentPageOrder }]),
  ];
}

function comparePage(file: DrawioFile, text: string): Difference[] {
  const { diagram, places } = parse(text);
  const drawn = draw(file, diagram);
  const lineOf = (isIt: (p: Place) => boolean) =>
    (places.find((p) => p.isDefinition && isIt(p))?.line ?? 0) + 1;
  const written = new Map(diagram.nodes.map((n) => [n.id, n]));
  const figure = new Map(drawn.nodes.map((n) => [n.id, n]));

  const nodes = diagram.nodes.flatMap((mine): Difference[] => {
    const line = lineOf((p) => p.id === mine.id);
    const theirs = figure.get(mine.id);
    if (!theirs) return [{ line, message: t().onlyInText(nameOf(mine)) }];
    return changed(partsOfNode(mine), partsOfNode(theirs), mine.id, line);
  });
  const edges = diagram.edges.map(canonical);
  const pairs = matchEdges(edges, drawn.edges, true);
  const links = edges.flatMap((mine, i): Difference[] => {
    const line = lineOf((p) => p.edge === i);
    const theirs = drawn.edges[pairs.get(i) ?? -1];
    const name = formatEdge(diagram.edges[i] as DiagramEdge);
    if (!theirs) return [{ line, message: t().onlyInText(name) }];
    return changed(partsOfEdge(mine), partsOfEdge(theirs), name, line);
  });
  const known = new Set(pairs.values());
  const extra = [
    ...drawn.nodes.filter((n) => !written.has(n.id)).map(nameOf),
    ...drawn.edges.filter((_, i) => !known.has(i)).map(formatEdge),
  ];
  return [
    ...[...nodes, ...links].sort((a, b) => (a.line ?? 0) - (b.line ?? 0)),
    ...extra.map((name) => ({ line: undefined, message: t().onlyInDiagram(name) })),
  ];
}

/** 図の構造を、テキストの書き方（丸の形・要求のまとめ方）にそろえて読む。 */
function draw(file: DrawioFile, text: Diagram): Diagram {
  const known = text.nodes.map((n) => n.id);
  const [balls, groups] = [writtenBalls(file, text), writtenGroups(text)];
  const read = () => readDiagram(file, known, balls, groups).diagram;
  const isKnown = new Set(known);
  // 読みにくい id は、取り込んだときに付く id で知らせる
  const renamed = friendlyIds(
    file,
    read().nodes.filter((n) => !isKnown.has(n.id)),
    known,
  );
  if (renamed.size === 0) return read();
  file.rename(renamed);
  return read();
}

const nameOf = ({ id, label }: DiagramNode) => `${id} [${escapeLabel(label)}]`;

type Parts = [Part, string][];

function changed(mine: Parts, theirs: Parts, name: string, line: number): Difference[] {
  return mine.flatMap(([part, value], i) => {
    const other = theirs[i]?.[1] ?? '';
    // 前後と連続の空白は、図では見分けられない
    if (plain(value) === plain(other)) return [];
    return [{ line, message: t().different(name, part, show(value), show(other)) }];
  });
}

const plain = (value: string) => value.replace(/\s+/g, ' ').trim();
const show = (value: string) => escapeLabel(value.trim());

function partsOfNode(node: DiagramNode): Parts {
  const { label, parent, group, shape, like, requirement, members, fill, collapsed } = node;
  // 四角は、図では形のない図形と同じ
  const kind = [
    group ? 'group' : '',
    shape && shape !== 'rect' ? `@${shape}` : '',
    like ? `@like(${like})` : '',
  ];
  return [
    ['label', label],
    ['shape', kind.filter((k) => k !== '').join(' ')],
    ['fill', fill ? fillMark(fill) : ''],
    ['collapsed', collapsed ? `@${COLLAPSED}` : ''],
    ['parent', parent ?? ''],
    ['id', requirement?.id ?? ''],
    ['text', requirement?.text ?? ''],
    [shape === 'table' ? 'columns' : 'members', (members ?? []).join('\n')],
  ];
}

function partsOfEdge(edge: DiagramEdge): Parts {
  return [
    ['source', endText(edge, 'source')],
    ['target', endText(edge, 'target')],
    ['arrow', edge.arrow],
    ['label', edge.label],
    ...END_LABELS.map((end): Parts[number] => [end, edge[end] ?? '']),
  ];
}
