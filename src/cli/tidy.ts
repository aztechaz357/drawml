import { DIAGRAM, TEXT } from '../core/files';
import { t } from '../core/messages';
import { pageNames, rearrangeBook, rerouteBook } from '../core/pages';
import { rawOf, read, write, xmlOf } from './figure';
import type { Memory } from './memory';
import { diagramOf } from './sync';

/** 図そのものか、テキストと同じ名前の図。どちらでもないか、図がなければ例外。 */
export function figureOf(file: string): string {
  if (!DIAGRAM.test(file) && !TEXT.test(file)) throw new Error(t().needEither(file));
  if (DIAGRAM.test(file)) {
    if (read(file) === undefined) throw new Error(t().notFound(file));
    return file;
  }
  const diagram = diagramOf(file);
  if (read(diagram) === undefined) throw new Error(t().noDiagram(diagram));
  return diagram;
}

/** 図形の上を通る矢印を引き直し、引き直した数と、残った数を返す。 */
// @trace SPEC-CLI-011
export function rerouteFile(diagram: string, memory: Memory): { moved: number; left: number } {
  let counts = { moved: 0, left: 0 };
  change(diagram, memory, (source) => {
    const { xml, moved, left } = rerouteBook(source);
    counts = { moved, left };
    return xml;
  });
  return counts;
}

/** page 番目（0 から）のページを並べ直す。もう並んでいれば、何も書かずに false を返す。 */
// @trace SPEC-CLI-012
export const arrangeFile = (diagram: string, page: number, memory: Memory): boolean =>
  change(diagram, memory, (source) => rearrangeBook(source, page));

/**
 * 並べ直すページを、名前か、1 からの番号で選ぶ。名前を先に見る。
 * 1 つに決まらなければ page は undefined で、names から選び直してもらう。
 */
// @trace SPEC-CLI-012
export function choosePage(diagram: string, wanted?: string): { page?: number; names: string[] } {
  const names = pageNames(xmlOf(diagram, read(diagram) ?? ''));
  if (wanted === undefined) return names.length > 1 ? { names } : { page: 0, names };
  const found = names.flatMap((name, i) => (name === wanted ? [i] : []));
  if (found.length === 1) return { page: found[0], names };
  const number = /^\d+$/.test(wanted) ? Number(wanted) : 0;
  const isNumber = found.length === 0 && number >= 1 && number <= names.length;
  return isNumber ? { page: number - 1, names } : { names };
}

/** 最後の引き直しか並べ直しの前に戻す。その後に図が変わっていれば、戻さない。 */
// @trace SPEC-CLI-013
export function undoFile(diagram: string, memory: Memory): void {
  const before = memory.before(diagram);
  if (!before) throw new Error(t().nothingToUndo(diagram));
  if (!before.isFor(read(diagram) ?? '')) throw new Error(t().cannotUndo(diagram));
  write(diagram, before.source);
  memory.forget(diagram);
}

/** 図を書き換え、変更前の図を覚える。変わらなければ、何も書かずに false を返す。 */
function change(diagram: string, memory: Memory, edit: (source: string) => string): boolean {
  // 書く前に、ほかのアプリが保存したら、読み直してやり直す
  for (let i = 0; i < 10; i++) {
    const raw = read(diagram);
    if (raw === undefined) throw new Error(t().notFound(diagram));
    const source = xmlOf(diagram, raw);
    const xml = edit(source);
    if (xml === source) return false;
    const after = rawOf(diagram, raw, xml);
    if (read(diagram) !== raw) continue;
    // 先に覚える。書いた後に止まっても、戻せるようにするため
    memory.keep(diagram, raw, after);
    write(diagram, after);
    return true;
  }
  throw new Error(t().keepsChanging(diagram));
}
