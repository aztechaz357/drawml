import { describe, expect, it } from 'vitest';
import { DrawioFile } from '../../src/core/drawio';
import { extract } from '../../src/core/extract';
import { ICONS, resolveShape } from '../../src/core/icons';
import { parse } from '../../src/core/parser';
import { patch } from '../../src/core/patch';
import { hits } from '../../src/core/router';
import { styleValue } from '../../src/core/style';
import { drawnLines } from '../../src/core/wiring';
import { box, wrap } from '../fixtures';

const read = (text: string) => {
  const r = parse(text);
  expect(r.errors).toEqual([]);
  return r.diagram;
};
const save = (xml: string, next: string, base?: string) =>
  patch(xml, read(next), base === undefined ? undefined : read(base));
const cell = (xml: string, id: string) => {
  const c = DrawioFile.parse(xml).cells.get(id);
  if (!c) throw new Error(`${id} がない`);
  return c;
};

describe('AWS と Azure のアイコン', () => {
  // @verifies SPEC-DSL-008
  it('UT-ICN-01 どのアイコンの名前も自分自身を指し、重ならない', () => {
    expect(ICONS.length).toBeGreaterThan(900);
    expect(new Set(ICONS.map((i) => i.name)).size).toBe(ICONS.length);
    for (const { name } of ICONS) {
      expect(name).toMatch(/^(aws|azure|electrical)\.[a-z0-9_]+$/);
      expect(resolveShape(name)).toBe(name);
    }
  });

  // @verifies SPEC-DSL-008
  it.each([
    ['aws.lambda', 'aws.lambda'],
    ['AWS.Lambda', 'aws.lambda'],
    ['aws.step-functions', 'aws.step_functions'],
    ['aws.cloudwatch', 'aws.cloudwatch'],
    ['aws.identity_and_access_management', 'aws.iam'],
    ['aws.elb', 'aws.elastic_load_balancing'],
    ['azure.aks', 'azure.kubernetes_services'],
    ['azure.vm', 'azure.virtual_machine'],
    ['azure.key_vault', 'azure.key_vaults'],
    ['azure.Azure_Cosmos_DB', 'azure.cosmos_db'],
    ['azure.functions', 'azure.function_apps'],
  ])('UT-ICN-02 %s を %s と読む', (written, name) => {
    expect(read(`n [N] @${written}`).nodes[0]?.shape).toBe(name);
  });

  // @verifies SPEC-DSL-009
  it.each([
    ['aws.lamda', '@aws.lambda'],
    ['azure.cosmos', '@azure.cosmos_db'],
    ['lambda', '@aws.lambda'],
    ['cylindr', '@cylinder'],
  ])('UT-ICN-03 知らない形「%s」には %s を示す', (written, close) => {
    const [error] = parse(`n [N] @${written}`).errors;
    expect(error?.message).toContain(`「@${written}」という形はありません`);
    expect(error?.message).toContain(close);
    expect(parse('n [N] @zzzzzzzzzz').errors[0]?.message).toBe(
      '「@zzzzzzzzzz」という形はありません',
    );
  });

  // @verifies SPEC-PAT-020
  it('UT-ICN-04 AWS と Azure のアイコンを、パレットと同じ大きさで作る', () => {
    const { xml } = save('', 'fn [Order] @aws.lambda\ndb [Orders] @azure.sql_database\nfn -> db');
    const fn = cell(xml, 'fn');
    expect(fn.rect).toMatchObject({ width: 78, height: 78 });
    expect(styleValue(fn.style, 'shape')).toBe('mxgraph.aws4.resourceIcon');
    expect(styleValue(fn.style, 'resIcon')).toBe('mxgraph.aws4.lambda');
    expect(styleValue(fn.style, 'fillColor')).toBe('#ED7100');
    const db = cell(xml, 'db');
    expect(styleValue(db.style, 'image')).toBe('img/lib/azure2/databases/SQL_Database.svg');
    expect(db.rect.height).toBeGreaterThan(db.rect.width);
    expect(extract(xml).text).toContain('db [Orders]  @azure.sql_database');
  });

  // @verifies SPEC-EXT-009
  it('UT-ICN-05 図のアイコンを名前で読み、知らないアイコンには名前を付けない', () => {
    const aws = (icon: string) =>
      `html=1;shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.${icon};`;
    const azure =
      'image;aspect=fixed;html=1;points=[];image=img/lib/azure2/compute/Function_Apps.svg;';
    const xml = wrap(
      [
        box('a', 'A', [0, 0], aws('cloudwatch_2')),
        box('b', 'B', [200, 0], aws('not_yet_known')),
        box('c', 'C', [400, 0], azure),
      ].join('\n'),
    );
    const { text } = extract(xml);
    expect(text).toBe('a [A]  @aws.cloudwatch\nb [B]\nc [C]  @azure.function_apps\n');
    // 名前を読めても、触っていないものの見た目は変えない
    const next = save(xml, text.replace('[C]', '[D]'), text).xml;
    expect(cell(next, 'c').style).toBe(azure);
  });

  // @verifies SPEC-PAT-020
  it('UT-ICN-06 ふつうの形とアイコンを切り替えても、中心を保ち、アイコンのスタイルを残さない', () => {
    const plain = wrap(box('n', 'N', [100, 100], 'rounded=0;whiteSpace=wrap;html=1;shadow=1;'));
    const toIcon = save(plain, 'n [N] @aws.s3', 'n [N]').xml;
    const icon = cell(toIcon, 'n');
    expect(icon.rect).toMatchObject({ x: 121, y: 91, width: 78, height: 78 });
    expect(styleValue(icon.style, 'shadow')).toBe('1');
    const back = cell(save(toIcon, 'n [N] @cylinder', 'n [N] @aws.s3').xml, 'n');
    expect(back.rect).toMatchObject({ x: 100, width: 120 });
    for (const key of ['resIcon', 'fillColor', 'aspect', 'fontColor']) {
      expect(styleValue(back.style, key), key).toBeUndefined();
    }
    expect(styleValue(back.style, 'whiteSpace')).toBe('wrap');
    const azure = cell(save(toIcon, 'n [N] @azure.aks', 'n [N] @aws.s3').xml, 'n');
    expect(styleValue(azure.style, 'resIcon')).toBeUndefined();
    expect(azure.rect.x + azure.rect.width / 2).toBeCloseTo(160, 0);
  });

  // @verifies SPEC-DSL-008 SPEC-PAT-002
  it('UT-ICN-07 アイコンの書き方だけを変えても、図は変わらない', () => {
    const { xml } = save('', 'n [N] @aws.iam');
    const r = save(xml, 'n [N] @aws.identity-and-access-management', 'n [N] @aws.iam');
    expect(r).toMatchObject({ changed: false, xml });
  });

  // @verifies SPEC-PAT-021
  it('UT-ICN-08 アイコンの下に出るラベルに、新しいノードを重ねない', () => {
    const base = 'fn [Fn] @aws.lambda\ndb [A very long table name] @aws.dynamodb\nfn -> db\n';
    const first = save('', base).xml;
    const { xml } = save(first, `${base}s3 [Files] @aws.s3\nfn -> s3\n`, base);
    const db = cell(xml, 'db').rect;
    const s3 = cell(xml, 's3').rect;
    expect(s3.y).toBeGreaterThanOrEqual(db.y + db.height + 18 + 20);
    const fresh = save('', 'a [A] @aws.s3\nb [B] @aws.s3\nc [C] @aws.s3\na -> b\na -> c').xml;
    const [b, c] = ['b', 'c'].map((id) => cell(fresh, id).rect).sort((p, q) => p.y - q.y);
    expect((c?.y ?? 0) - ((b?.y ?? 0) + (b?.height ?? 0))).toBeGreaterThanOrEqual(40 + 18);
  });

  // @verifies SPEC-PAT-021
  it('UT-ICN-09 足した矢印を、アイコンの下に出るラベルの上に通さない', () => {
    const text =
      'fn [Orders] @aws.lambda\na [Table] @aws.dynamodb\nb [Files] @aws.s3\nfn -> a\nfn -> b\n';
    const { xml } = save('', text);
    const file = DrawioFile.parse(xml);
    const labels = ['fn', 'a', 'b'].map((id) => {
      const r = cell(xml, id).rect;
      return { x: r.x + 15, y: r.y + r.height, width: r.width - 30, height: 18 };
    });
    const lines = [...drawnLines(file).values()];
    expect(lines.length).toBe(2);
    for (const line of lines) expect(labels.filter((r) => hits(line, r))).toEqual([]);
  });
});
