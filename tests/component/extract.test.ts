import { describe, expect, it } from 'vitest';
import { DrawioError } from '../../src/core/drawio';
import { extract } from '../../src/core/extract';
import { box, compress, line, SAMPLE, SWIMLANE, wrap } from '../fixtures';

const SAMPLE_TEXT = `client [Web Browser]

group backend [Backend] {
  api [API]  @rounded
  db  [DB]  @cylinder
}

client -> api : HTTPS
api --> db : SQL
`;

describe('図からテキストを作る', () => {
  // @verifies SPEC-EXT-001 SPEC-EXT-003
  it('UT-EXT-01 圧縮あり・なしのどちらからも、同じテキストを作る', () => {
    expect(extract(SAMPLE).text).toBe(SAMPLE_TEXT);
    expect(extract(compress(SAMPLE)).text).toBe(SAMPLE_TEXT);
  });

  // @verifies SPEC-EXT-001
  it('UT-EXT-02 mxGraphModel だけのファイルを読む', () => {
    const model = /<mxGraphModel[\s\S]*<\/mxGraphModel>/.exec(SAMPLE)?.[0] as string;
    expect(extract(model).text).toBe(SAMPLE_TEXT);
  });

  // @verifies SPEC-EXT-005
  it('UT-EXT-03 読みやすい id だけなら、図を変えない', () => {
    expect(extract(SAMPLE).xml).toBe(SAMPLE);
  });

  // @verifies SPEC-EXT-004
  it('UT-EXT-04 ラベルのない図形も出す。ほかの線につながる線は出さず、数を知らせる', () => {
    const r = extract(
      wrap(
        [
          box('a', 'A'),
          box('deco', '', [0, 0], 'shape=cylinder3;html=1;'),
          box('image', '', [0, 0], 'shape=mxgraph.basic.star;html=1;'),
          box('junction', ''),
          line('e1', 'a', 'junction'),
          line('e2', 'a', 'e1'),
        ].join('\n'),
      ),
    );
    expect(r.text).toBe(
      'a        [A]\ndeco     []  @cylinder\nimage    []\njunction []\n\na -> junction\n',
    );
    expect(r.hidden).toBe(1);
  });

  // @verifies SPEC-EXT-003 SPEC-EXT-004 SPEC-EXT-005
  it('UT-EXT-11 ラベルのない図形の id は、形から付ける。グループの中も出す', () => {
    const cylinder = 'shape=cylinder3;html=1;';
    const r = extract(
      wrap(
        [
          box('2', '', [0, 0, 300, 200], SWIMLANE),
          box('3', '', [10, 40], cylinder, '2'),
          box('4', '', [10, 120], cylinder, '2'),
          box('5', '', [0, 300], 'shape=mxgraph.basic.star;html=1;'),
        ].join('\n'),
      ),
    );
    expect(r.text).toBe(
      'group node [] {\n  cylinder   []  @cylinder\n  cylinder_2 []  @cylinder\n}\n\nnode_2 []\n',
    );
    expect(r.hidden).toBe(0);
    expect(extract(r.xml)).toMatchObject({ text: r.text, xml: r.xml });
  });

  // @verifies SPEC-EXT-004
  it('UT-EXT-12 表の空のセルや、並んだ部品の区切り線は出さない', () => {
    const r = extract(
      wrap(
        [
          box('t', 'T', [0, 0], 'shape=table;startSize=30;container=1;childLayout=tableLayout;'),
          box('r1', '', [0, 30], 'shape=tableRow;horizontal=0;', 't'),
          box('c1', 'PK', [0, 0], 'shape=partialRectangle;', 'r1'),
          box('c2', '', [30, 0], 'shape=partialRectangle;', 'r1'),
          box('r2', '', [0, 60], 'shape=tableRow;horizontal=0;', 't'),
          box('c3', '', [0, 0], 'shape=partialRectangle;', 'r2'),
          box('s', 'S', [0, 0], 'swimlane;childLayout=stackLayout;'),
          box('i', 'item', [0, 30], 'ellipse;', 's'),
          box('d', '', [0, 60], 'line;', 's'),
        ].join('\n'),
      ),
    );
    expect(r.text).toBe(
      'group t [T] {\n  group r1 [] {\n    c1 [PK]\n  }\n}\n\ngroup s [S] {\n  i [item]  @ellipse\n}\n',
    );
    expect(r.hidden).toBe(4);
  });

  // @verifies SPEC-EXT-005
  it('UT-EXT-05 読みにくい id を付け替え、親と矢印の参照も直す', () => {
    const p = 'sXNEuXzzyyvOhFIzrWbD';
    const r = extract(
      wrap(
        [
          box(`${p}-1`, 'Back End', [0, 0, 300, 200], SWIMLANE),
          box(`${p}-2`, 'Auth<br>Service', [10, 40], 'html=1;', `${p}-1`),
          box('7', '認証サービス'),
          box('8', '認証サービス'),
          box('9', '!!!'),
          line(`${p}-3`, `${p}-2`, '7'),
        ].join('\n'),
      ),
    );
    expect(r.text).toBe(
      [
        'group back_end [Back End] {',
        '  auth_service [Auth\\nService]',
        '}',
        '',
        '認証サービス   [認証サービス]',
        '認証サービス_2 [認証サービス]',
        'node           [!!!]',
        '',
        'auth_service -> 認証サービス',
        '',
      ].join('\n'),
    );
    expect(r.xml).not.toContain(`${p}-1`);
    expect(r.xml).toContain('source="auth_service" target="認証サービス"');
    expect(extract(r.xml)).toMatchObject({ text: r.text, xml: r.xml });
  });

  // @verifies SPEC-EXT-005
  it('UT-EXT-06 付け替えた id が、既存の id とぶつからない', () => {
    const r = extract(wrap([box('2', 'API'), box('api', 'x')].join('\n')));
    expect(r.text).toBe('api_2 [API]\napi   [x]\n');
  });

  // @verifies SPEC-EXT-006
  it.each(['UserObject', 'object'])('UT-EXT-07 %s で包まれた図形', (tag) => {
    const r = extract(
      wrap(`        <${tag} label="API" link="https://example.com" id="5">
          <mxCell style="html=1;" parent="1" vertex="1">
            <mxGeometry width="120" height="60" as="geometry" />
          </mxCell>
        </${tag}>`),
    );
    expect(r.text).toBe('api [API]\n');
    expect(r.xml).toContain('id="api"');
  });

  // @verifies SPEC-EXT-007
  it('UT-EXT-08 線の上に別に置いたラベル', () => {
    const label = `        <mxCell id="l1" value="HTTPS" style="edgeLabel;html=1;" parent="e1" vertex="1" connectable="0">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>`;
    const r = extract(wrap([box('a', 'A'), box('b', 'B'), line('e1', 'a', 'b'), label].join('\n')));
    expect(r.text).toContain('a -> b : HTTPS');
    expect(r.text).not.toContain('l1');
    expect(r.hidden).toBe(0);
  });

  // @verifies SPEC-EXT-003
  it('UT-EXT-09 別のレイヤーの図形も、グループの外として読む', () => {
    const r = extract(
      wrap(
        `        <mxCell id="layer2" value="メモ" parent="0" />\n${box('a', 'A', [0, 0], '', 'layer2')}`,
      ),
    );
    expect(r.text).toBe('a [A]\n');
  });

  // @verifies SPEC-EXT-001
  it('UT-EXT-10 空のファイルは空の図、Draw.io でない内容はエラー', () => {
    expect(extract('').text).toBe('');
    expect(() => extract('<html></html>')).toThrow(DrawioError);
    expect(() => extract('こんにちは')).toThrow(DrawioError);
    expect(() => extract('<mxfile><diagram>%%%</diagram></mxfile>')).toThrow(DrawioError);
  });
});
