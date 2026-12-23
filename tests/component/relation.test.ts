import { describe, expect, it } from 'vitest';
import { DrawioFile } from '../../src/core/drawio';
import { extract } from '../../src/core/extract';
import { format } from '../../src/core/formatter';
import { RELATIONS } from '../../src/core/model';
import { parse } from '../../src/core/parser';
import { patch } from '../../src/core/patch';
import { pull } from '../../src/core/pull';
import { box, compress, line, wrap } from '../fixtures';

const HEAD = 'a [A]\nb [B]\n\n';
const diagram = (text: string) => {
  const result = parse(text);
  expect(result.errors, text).toEqual([]);
  return result.diagram;
};
// パレットの線のスタイル
const DEPENDENCY = 'endArrow=open;edgeStyle=none;endSize=12;dashed=1;html=1;strokeColor=red;';
const CONTAINMENT =
  'rounded=0;html=1;labelBackgroundColor=none;endArrow=none;edgeStyle=elbowEdgeStyle;elbow=vertical;startArrow=sysMLPackCont;startSize=12;';
const drawn = (...lines: string[]) =>
  wrap([box('a', 'A', [0, 0]), box('b', 'B', [400, 0]), ...lines].join('\n'));
const dependency = (kind: string, id = 'e') =>
  line(id, 'a', 'b', `&lt;&lt;${kind}&gt;&gt;`, DEPENDENCY);
const edgeOf = (xml: string) => {
  const edges = [...DrawioFile.parse(xml).cells.values()].filter((c) => c.isEdge);
  expect(edges).toHaveLength(1);
  return edges[0] as (typeof edges)[number];
};

describe('SysML 要求図の関係', () => {
  // @verifies SPEC-DSL-012
  it('UT-REL-01 関係の種類と包含を書け、書き直しても同じになる', () => {
    expect(RELATIONS).toEqual(['satisfy', 'verify', 'deriveReqt', 'refine', 'trace', 'copy']);
    const text = `${HEAD}${RELATIONS.map((k) => `a -${k}-> b\n`).join('')}a +-- b : 含む\n`;
    const d = diagram(text);
    expect(d.edges.map((e) => e.arrow)).toEqual([...RELATIONS.map((k) => `-${k}->`), '+--']);
    expect(format(d)).toBe(text);
  });

  // @verifies SPEC-DSL-012
  it('UT-REL-02 知らない種類には候補を示し、関係に付けたラベルは断る', () => {
    const [wrong] = parse(`${HEAD}a -satisfies-> b\n`).errors;
    expect(wrong).toMatchObject({ line: 4, start: 2, end: 14 });
    expect(wrong?.message).toContain('-satisfy->');
    expect(parse(`${HEAD}a -DeriveReqt-> b\n`).errors[0]?.message).toContain('-deriveReqt->');
    for (const kind of RELATIONS) {
      expect(parse(`${HEAD}a -foo-> b\n`).errors[0]?.message).toContain(kind);
    }
    expect(parse(`${HEAD}a -satisfy-> b : x\n`).errors).toHaveLength(1);
  });

  // @verifies SPEC-EXT-012 SPEC-PAT-001
  it('UT-REL-03 パレットの線を関係と包含として読み、変えなければ全ての文字を保つ', () => {
    const cases = [
      ...RELATIONS.map((k) => [dependency(k), `a -${k}-> b`] as const),
      [line('e', 'a', 'b', '', CONTAINMENT), 'a +-- b'] as const,
    ];
    for (const [cell, expected] of cases) {
      for (const xml of [drawn(cell), compress(drawn(cell))]) {
        const out = extract(xml);
        expect(out.text).toBe(`${HEAD}${expected}\n`);
        expect(patch(xml, diagram(out.text))).toMatchObject({ changed: false, xml });
      }
    }
    expect(extract(drawn(dependency('import'))).text).toContain('a --> b : <<import>>');
    const solid = line('e', 'a', 'b', '&lt;&lt;copy&gt;&gt;', 'endArrow=open;html=1;');
    expect(extract(drawn(solid)).text).toContain('a -> b : <<copy>>');
  });

  // @verifies SPEC-PAT-027
  it('UT-REL-04 種類を書き換えると、ラベルだけが変わる', () => {
    const xml = drawn(dependency('satisfy'));
    const result = patch(
      xml,
      diagram(`${HEAD}a -verify-> b\n`),
      diagram(`${HEAD}a -satisfy-> b\n`),
    );
    expect(result.xml).toBe(xml.replace('satisfy', 'verify'));
  });

  // @verifies SPEC-PAT-027
  it('UT-REL-05 新しく書くと、矢じり・点線・ラベルがパレットと同じになる', () => {
    const made = edgeOf(patch('', diagram(`${HEAD}a -satisfy-> b\n`)).xml);
    expect(made.label).toBe('&lt;&lt;satisfy&gt;&gt;');
    for (const s of ['endArrow=open', 'endSize=12', 'dashed=1']) expect(made.style).toContain(s);
    const part = edgeOf(patch('', diagram(`${HEAD}a +-- b\n`)).xml);
    for (const s of ['startArrow=sysMLPackCont', 'startSize=12', 'endArrow=none']) {
      expect(part.style).toContain(s);
    }
    expect(part.style).not.toContain('dashed');
  });

  // @verifies SPEC-PAT-027 SPEC-PUL-009
  it('UT-REL-06 関係・包含・ふつうの矢印を、テキストからも図からも互いに変えられる', () => {
    const forms = ['-satisfy-> b', '-copy-> b', '+-- b', '-> b', '<- b', '--> b : x', '-- b'];
    for (const from of forms) {
      const before = `${HEAD}a ${from}\n`;
      const xml = patch('', diagram(before)).xml;
      for (const to of forms) {
        const after = `${HEAD}a ${to}\n`;
        const result = patch(xml, diagram(after), diagram(before));
        expect(extract(result.xml).text, `${from} → ${to}`).toBe(after);
        expect(pull(result.xml, before, before)).toMatchObject({ text: after, conflicts: [] });
      }
    }
  });

  // @verifies SPEC-PUL-009
  it('UT-REL-07 ラベルで書いた前からの関係はそのまま使え、図で種類を変えたら新しい書き方にする', () => {
    const old = `${HEAD}a --> b : <<satisfy>>\n`;
    const xml = drawn(dependency('satisfy'));
    expect(pull(xml, old, old)).toMatchObject({ text: old, xml, conflicts: [] });
    expect(patch(xml, diagram(old), diagram(old)).xml).toBe(xml);
    const next = `${HEAD}a -satisfy-> b\n`;
    expect(patch(xml, diagram(next), diagram(old)).xml).toBe(xml);
    expect(pull(drawn(dependency('trace')), old, old).text).toBe(`${HEAD}a -trace-> b\n`);
  });

  // @verifies SPEC-PUL-009
  it('UT-REL-08 両方で種類を変えたらテキストを残して知らせ、書き間違いにはしない', () => {
    const base = `${HEAD}a -satisfy-> b\n`;
    const plain = drawn(line('e', 'a', 'b', 'x', DEPENDENCY));
    for (const mine of ['a -verify-> b', 'a --> b : y']) {
      const text = `${HEAD}${mine}\n`;
      const out = pull(plain, text, base);
      expect(out.text).toBe(text);
      expect(out.conflicts).toHaveLength(1);
      expect(patch(out.xml, diagram(out.text), diagram(out.base)).warnings).toEqual([]);
    }
  });

  // @verifies SPEC-PUL-009
  it('UT-REL-09 同じ 2 つの間の、種類の違う関係を取り違えない', () => {
    const one = `${HEAD}a -satisfy-> b\n`;
    const two = drawn(dependency('satisfy'), dependency('trace', 'f'));
    expect(pull(two, one, one).text).toBe(`${one}a -trace-> b\n`);
    const both = `${one}a -trace-> b\n`;
    expect(patch(two, diagram(one), diagram(both)).xml).not.toContain('trace');
    // テキストと図で別々の種類を足した
    const added = pull(drawn(dependency('trace')), `${HEAD}a -copy-> b\n`, HEAD);
    expect(added.text).toBe(`${HEAD}a -copy-> b\na -trace-> b\n`);
  });
});
