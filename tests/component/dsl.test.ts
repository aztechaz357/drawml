import { describe, expect, it } from 'vitest';
import { format } from '../../src/core/formatter';
import { parse } from '../../src/core/parser';

function ok(text: string) {
  const r = parse(text);
  expect(r.errors).toEqual([]);
  return r.diagram;
}
const errorsOf = (text: string) => parse(text).errors.map((e) => `${e.line}: ${e.message}`);

describe('構文を読む', () => {
  // @verifies SPEC-DSL-001
  it('UT-DSL-01 ノードの id・ラベル・形を読む', () => {
    expect(ok('client [Web Browser]\ndb   [PostgreSQL]  @cylinder').nodes).toEqual([
      { id: 'client', label: 'Web Browser', parent: null, group: false },
      { id: 'db', label: 'PostgreSQL', parent: null, group: false, shape: 'cylinder' },
    ]);
  });

  // @verifies SPEC-DSL-001
  it('UT-DSL-02 ラベルの中の角括弧と @ をそのまま読む', () => {
    expect(ok('a [x[0] @home]').nodes[0]?.label).toBe('x[0] @home');
  });

  // @verifies SPEC-DSL-002
  it.each(['->', '<-', '<->', '--', '-->', '<--', '<-->', '---'])('UT-DSL-03 矢印 %s', (arrow) => {
    for (const text of [`a ${arrow} b : 送る: x`, `a${arrow}b: 送る: x`]) {
      expect(ok(`a [A]\nb [B]\n${text}`).edges).toEqual([
        { source: 'a', target: 'b', label: '送る: x', arrow },
      ]);
    }
  });

  // @verifies SPEC-DSL-002
  it('UT-DSL-04 ラベルのない矢印', () => {
    expect(ok('a [A]\nb [B]\na -> b').edges[0]?.label).toBe('');
  });

  // @verifies SPEC-DSL-003
  it('UT-DSL-05 グループの中に、定義と id だけの行を書ける', () => {
    const d = ok('api [API]\ngroup g [G] {\n  api\n  group h [H] {\n    db [DB]\n  }\n}');
    expect(d.nodes.map((n) => [n.id, n.parent, n.group])).toEqual([
      ['api', 'g', false],
      ['g', null, true],
      ['h', 'g', true],
      ['db', 'h', false],
    ]);
  });

  // @verifies SPEC-DSL-003
  it('UT-DSL-06 グループの後ろで定義した id も入れられる', () => {
    expect(ok('group g [G] {\n  api\n}\napi [API]').nodes.find((n) => n.id === 'api')?.parent).toBe(
      'g',
    );
  });

  // @verifies SPEC-DSL-004
  it('UT-DSL-07 改行・バックスラッシュ・コメント', () => {
    const d = ok('# 説明\n\n  # 字下げした説明\na [1 行目\\n2 行目 C:\\\\new #1]');
    expect(d.nodes[0]?.label).toBe('1 行目\n2 行目 C:\\new #1');
  });

  // @verifies SPEC-DSL-005
  it('UT-DSL-08 日本語とハイフンの id', () => {
    const d = ok('認証 [認証サービス]\nweb-app [Web]\n認証->web-app');
    expect(d.edges[0]).toMatchObject({ source: '認証', target: 'web-app' });
  });

  // @verifies SPEC-DSL-001
  it('UT-DSL-09 CRLF の改行', () => {
    expect(ok('a [A]\r\nb [B]\r\n').nodes[0]?.label).toBe('A');
  });
});

describe('書き間違いを示す', () => {
  // @verifies SPEC-DSL-006
  it.each([
    ['a [A]\na -> b', '2: 「b」は定義されていません'],
    ['a [A]\na [B]', '2: 「a」は 1 行目で定義済みです'],
    ['group g [G] {\na [A]', '1: グループ「g」が閉じられていません（} がありません）'],
    ['}', '1: 対応する { がありません'],
    ['a [A] @sphere', '1: 「@sphere」という形はありません。@azure.sphere のことですか？'],
    ['a [A', '1: 読み取れない行です'],
    ['group g [G] {\n  x\n}', '2: 「x」は定義されていません'],
    ['a [A]\na', '2: id だけの行は、グループの中で使います'],
    [
      'a [A]\ngroup g [G] {\na\n}\ngroup h [H] {\na\n}',
      '6: 「a」はすでにグループ「g」に入っています',
    ],
    ['group g [G] {\n}\ngroup h [H] {\ng\n}', undefined],
    ['group g [G] {\ngroup h [H] {\ng\n}\n}', '3: グループ「g」を、自分の中に入れています'],
  ])('UT-DSL-10 %j', (text, message) => {
    expect(errorsOf(text)).toEqual(message ? [message] : []);
  });

  // @verifies SPEC-DSL-006
  it('UT-DSL-11 間違いの場所を桁で示す', () => {
    expect(parse('a [A]\na -> b').errors[0]).toMatchObject({ line: 2, start: 5, end: 6 });
  });
});

describe('構文を書く', () => {
  // @verifies SPEC-DSL-007
  it('UT-DSL-12 書いて読むと元に戻る', () => {
    const text = [
      'client [Web Browser]',
      '',
      'group backend [Backend\\nCluster] {',
      '  api [API [v2]]  @rounded',
      '  group store [] {',
      '    db  [C:\\\\new]  @cylinder',
      '    log [Log]',
      '  }',
      '}',
      '',
      'client -> api : HTTPS',
      'api --> db',
      '',
    ].join('\n');
    const d = ok(text);
    expect(format(d)).toBe(text);
    expect(ok(format(d))).toEqual(d);
  });

  // @verifies SPEC-DSL-007
  it('UT-DSL-13 何もない図', () => {
    expect(format({ nodes: [], edges: [] })).toBe('');
  });
});
