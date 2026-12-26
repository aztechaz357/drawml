import { reuse } from './classes';
import { quoteLabel } from './formatter';
import { COLUMN_OF, type DiagramEdge, type DiagramNode, ENDS, ID_PATTERN } from './model';
import { splitColumn } from './tables';

const PLAIN = new RegExp(`^${ID_PATTERN}$`, 'u');
/** 「total: int」の、型より前。 */
const TYPED = /^([^:]*[^:\s])\s*:/u;
const WRITTEN = /^(?:"(.*)"|([^#]*))(?:#(\d+))?$/su;

/** 矢印の端に書く、列の名前。印と型は含めない。 */
export function columnName(member: string): string {
  const { name } = splitColumn(member);
  return TYPED.exec(name)?.[1] ?? (name || '_');
}

/** 列ごとの、矢印の端での書き方。同じ名前の 2 つ目からは、#2 のように上からの順を付ける。 */
// @trace SPEC-DSL-024
export function columnRefs(members: string[]): string[] {
  const seen = new Map<string, number>();
  return members.map((member) => {
    const name = columnName(member);
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    return (PLAIN.test(name) ? name : quoteLabel(name)) + (n > 1 ? `#${n}` : '');
  });
}

/** 引用符の中を、元の文字に戻す。 */
export const unquote = (text: string) =>
  text.replace(/\\([n\\"])/g, (_, c: string) => (c === 'n' ? '\n' : c));

/** 書いてある名前と、同じ名前の中での順。 */
export function readRef(written: string): { name: string; n: number } {
  const [, quoted, plain = '', n = '1'] = WRITTEN.exec(written) ?? [];
  return { name: quoted === undefined ? plain : unquote(quoted), n: Number(n) };
}

/** 書いた名前が指す列の番号。なければ -1。型まで含めた書き方でもよい。 */
export function findColumn(members: string[], written: string): number {
  const { name, n } = readRef(written);
  const pick = (names: string[]) => names.flatMap((m, i) => (m === name ? [i] : []))[n - 1] ?? -1;
  const at = pick(members.map(columnName));
  return at >= 0 ? at : pick(members.map((m) => splitColumn(m).name));
}

/** from での列の書き方を、同じ行の to での書き方に直す。行が残っていなければ undefined。 */
// @trace SPEC-PAT-049
function followColumn(from: string[], to: string[], ref: string): string | undefined {
  const kept = reuse([...from.keys()], from, to);
  return columnRefs(to)[kept.indexOf(columnRefs(from).indexOf(ref))];
}

type MembersOf = (id: string) => DiagramNode['members'];

/** 列の名前の変更や並べ替えに合わせて、矢印の端を書き直す。to にない列は、表だけにする。 */
export function followColumns(edge: DiagramEdge, from: MembersOf, to: MembersOf): DiagramEdge {
  let result = edge;
  for (const end of ENDS) {
    const key = COLUMN_OF[end];
    const ref = edge[key];
    if (ref === undefined) continue;
    const { [key]: _, ...rest } = result;
    const next = followColumn(from(edge[end]) ?? [], to(edge[end]) ?? [], ref);
    result = next === undefined ? rest : { ...rest, [key]: next };
  }
  return result;
}
