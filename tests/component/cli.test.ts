import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Memory, stateDir } from '../../src/cli/memory';
import { run } from '../../src/cli/run';
import { Watcher } from '../../src/cli/watch';
import { box, wrap } from '../fixtures';

let dir = '';
let lines: string[] = [];
let errors: string[] = [];
const at = (name: string) => join(dir, name);
const read = (name: string) => readFileSync(at(name), 'utf8');
const write = (name: string, text: string) => writeFileSync(at(name), text);
const memory = () => new Memory(at('state'));

/** コマンドを実行し、終了コードを返す。ファイル名は一時フォルダの中のもの。 */
function drawml(...args: string[]): Promise<number> {
  lines = [];
  errors = [];
  return run(
    args.map((a) => (/\.\w+$/.test(a) && !isAbsolute(a) ? at(a) : a)),
    {
      out: (l) => lines.push(l),
      error: (l) => errors.push(l),
      version: '1.2.3',
      memory: memory(),
    },
  );
}

/** 図のラベルを、Draw.io で変えたように書き換える。 */
const editDiagram = (from: string, to: string, name = 'a.drawio') =>
  write(name, read(name).replace(`value="${from}"`, `value="${to}"`));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'drawml-cli-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

describe('コマンドライン', () => {
  // @verifies SPEC-CLI-002
  it('UT-CLI-01 テキストから図を作り、変えないで実行しても何も書き換えない', async () => {
    write('a.drawml', 'web [Web]\ndb  [DB]\n\nweb -> db : SQL\n');
    expect(await drawml('apply', 'a.drawml')).toBe(0);
    expect(lines).toEqual([`${at('a.drawio')} を作りました`]);
    const made = read('a.drawio');
    expect(made).toContain('value="SQL"');
    expect(await drawml('apply', 'a.drawml')).toBe(0);
    expect(lines).toEqual([`${at('a.drawml')} に変更はありません`]);
    expect(read('a.drawio')).toBe(made);
  });

  // @verifies SPEC-CLI-001
  it('UT-CLI-02 図からテキストを作り、今あるテキストは --force を付けたときだけ作り直す', async () => {
    write('a.drawml', 'web [Web]\n');
    await drawml('apply', 'a.drawml');
    rmSync(at('a.drawml'));
    expect(await drawml('extract', 'a.drawio')).toBe(0);
    expect(read('a.drawml')).toBe('web [Web]\n');

    write('a.drawml', '# memo\nweb [Web]\n');
    expect(await drawml('extract', 'a.drawio')).toBe(1);
    expect(errors[0]).toContain('--force');
    expect(read('a.drawml')).toContain('# memo');
    expect(await drawml('extract', '--force', 'a.drawio')).toBe(0);
    expect(read('a.drawml')).toBe('web [Web]\n');
  });

  // @verifies SPEC-CLI-001
  it('UT-CLI-03 読みにくい id は図でも付け替え、出せないものの数を知らせる', async () => {
    write('a.drawml', 'web [Web]\ndb [DB]\nweb -> db\n');
    await drawml('apply', 'a.drawml');
    rmSync(at('a.drawml'));
    const edge = /<mxCell id="([^"]+)"[^>]*edge="1"/.exec(read('a.drawio'))?.[1];
    const extra = `<mxCell id="x" edge="1" parent="1" source="web" target="${edge}"><mxGeometry relative="1" as="geometry" /></mxCell></root>`;
    write(
      'a.drawio',
      read('a.drawio')
        .replaceAll('"web"', '"sXNEuQ7bPq2LhK0aWzTd-1"')
        .replace('</root>', extra.replace('"web"', '"sXNEuQ7bPq2LhK0aWzTd-1"')),
    );
    expect(await drawml('extract', 'a.drawio')).toBe(0);
    expect(read('a.drawml')).toMatch(/^web \[Web\]$/m);
    expect(read('a.drawio')).not.toContain('sXNEuQ');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('1');
  });

  // @verifies SPEC-CLI-002 SPEC-CLI-004
  it('UT-CLI-04 図とテキストを別々に変えても、両方の変更が残る', async () => {
    write('a.drawml', '# memo\nweb [Web]\ndb [DB]\nold [Old]\n');
    await drawml('apply', 'a.drawml');
    editDiagram('Web', 'Site');
    write('a.drawml', '# memo\nweb [Web]\ndb [Database]\n');
    expect(await drawml('apply', 'a.drawml')).toBe(0);
    expect(read('a.drawml')).toBe('# memo\nweb [Site]\ndb [Database]\n');
    expect(read('a.drawio')).toContain('value="Site"');
    expect(read('a.drawio')).toContain('value="Database"');
    expect(read('a.drawio')).not.toContain('value="Old"');
  });

  // @verifies SPEC-CLI-003 SPEC-CLI-004
  it('UT-CLI-05 前回のテキストが分からなければ、テキストで変えたところを使い、図から何も消さない', async () => {
    write('a.drawml', 'web [Web]\ndb [DB]\n');
    await drawml('apply', 'a.drawml');
    rmSync(at('state'), { recursive: true });
    write('a.drawml', 'web [Site]\n');
    expect(await drawml('apply', 'a.drawml')).toBe(0);
    expect(read('a.drawml')).toBe('web [Site]\n');
    expect(read('a.drawio')).toContain('value="Site"');
    expect(read('a.drawio')).toContain('value="DB"');
    expect(errors).toHaveLength(1);
    // 残したものは、次にそろえたときテキストに出る
    await drawml('apply', 'a.drawml');
    expect(read('a.drawml')).toContain('db [DB]');
    // 記憶が壊れていても同じ
    const [file] = (await import('node:fs')).readdirSync(at('state'));
    write(join('state', file as string), '{');
    expect(memory().get(at('a.drawml'))).toBeUndefined();
  });

  // @verifies SPEC-CLI-002
  it('UT-CLI-06 BOM・改行の種類・.dio の名前を変えない', async () => {
    write('a.drawml', 'web [Web]\r\ndb [DB]\r\n');
    await drawml('apply', 'a.drawml');
    write('b.dio', `\uFEFF${read('a.drawio')}`);
    write('b.drawml', '\uFEFFweb [Web]\r\ndb [DB]\r\n');
    await drawml('apply', 'b.drawml');
    editDiagram('Web', 'Site', 'b.dio');
    write('b.drawml', read('b.drawml').replace('[DB]', '[Data]'));
    expect(await drawml('apply', 'b.drawml')).toBe(0);
    expect(read('b.drawml')).toBe('\uFEFFweb [Site]\r\ndb [Data]\r\n');
    expect(read('b.dio')).toMatch(/^\uFEFF<mxfile/);
    expect(read('b.dio')).toContain('value="Data"');
    expect(existsSync(at('b.drawio'))).toBe(false);
  });

  // @verifies SPEC-CLI-003 SPEC-CLI-006
  it('UT-CLI-07 書き間違いは場所を示して何も書かず、残りのファイルは続ける', async () => {
    write('bad.drawml', 'web [Web]\nweb -> nothing\n');
    write('good.drawml', 'a [A]\n');
    expect(await drawml('apply', 'bad.drawml', 'none.drawml', 'good.drawml')).toBe(1);
    expect(errors[0]).toContain(`${at('bad.drawml')}:2:8: `);
    expect(errors.join('\n')).toContain('none.drawml');
    expect(existsSync(at('bad.drawio'))).toBe(false);
    expect(existsSync(at('good.drawio'))).toBe(true);
  });

  // @verifies SPEC-CLI-006
  it('UT-CLI-08 使い方の間違いは 2、失敗は 1、成功は 0 で終わる', async () => {
    write('a.drawml', 'a [A]\n');
    write('broken.drawio', 'not xml');
    for (const [code, ...args] of [
      [0, '--help'],
      [0, '--version'],
      [2],
      [2, 'convert'],
      [2, 'apply'],
      [2, 'apply', '--force', 'a.drawml'],
      [2, 'extract', '--no-make-room', 'a.drawio'],
      [2, 'apply', '--what', 'a.drawml'],
      [1, 'extract', 'a.drawml'],
      [1, 'extract', 'none.drawio'],
      [1, 'extract', 'broken.drawio'],
      [1, 'apply', 'broken.drawio'],
      [1, 'watch', 'none.drawml'],
    ] as [number, ...string[]][]) {
      expect(await drawml(...args), args.join(' ')).toBe(code);
      expect(code === 0 ? errors : lines, args.join(' ')).toEqual([]);
      expect((code === 0 ? lines : errors).length, args.join(' ')).toBeGreaterThan(0);
    }
    expect(existsSync(at('broken.drawml'))).toBe(false);
  });

  // @verifies SPEC-CLI-002
  it('UT-CLI-09 伸びたクラスの下の図形をよけ、--no-make-room ならよけない', async () => {
    const text = (rows: string) => `a [A] @class {\n${rows}}\nb [B]\nc [C]\nd [D]\n`;
    const position = () =>
      ['b', 'c', 'd'].map(
        (id) => new RegExp(`id="${id}"[\\s\\S]*?<mxGeometry ([^>]*)>`).exec(read('a.drawio'))?.[1],
      );
    const grown = text(Array.from({ length: 30 }, (_, i) => `  row${i}\n`).join(''));
    for (const [option, isMoved] of [
      [[], true],
      [['--no-make-room'], false],
    ] as [string[], boolean][]) {
      rmSync(at('a.drawio'), { force: true });
      write('a.drawml', text('  x\n'));
      await drawml('apply', 'a.drawml');
      const before = position();
      write('a.drawml', grown);
      expect(await drawml('apply', ...option, 'a.drawml')).toBe(0);
      expect(`${position()}` !== `${before}`, option.join()).toBe(isMoved);
    }
  });

  // @verifies SPEC-CLI-009 SPEC-CLI-010
  it('UT-CLI-14 check は、違いと書き間違いを場所と一緒に出して 1 で終わり、何も書き換えない', async () => {
    mkdirSync(at('docs'));
    mkdirSync(at('node_modules'));
    write('docs/a.drawml', '# memo\nweb   [Web]\n');
    write('docs/b.drawml', 'b [B]\n');
    write('node_modules/x.drawml', 'broken [');
    await drawml('apply', 'docs/a.drawml', 'docs/b.drawml');
    rmSync(at('state'), { recursive: true });
    const folder = at('docs');
    expect(await drawml('check', folder, 'docs/a.drawml', 'docs/b.drawio')).toBe(0);
    expect(lines).toHaveLength(1);
    expect(errors).toEqual([]);

    editDiagram('Web', 'Site', 'docs/a.drawio');
    write('docs/b.drawml', 'b [B]\nb -> c\n');
    write('docs/c.drawml', 'c [C]\n');
    const all = () =>
      ['a.drawml', 'a.drawio', 'b.drawml', 'b.drawio'].map((f) => read(`docs/${f}`));
    const before = all();
    expect(await drawml('check', folder)).toBe(1);
    expect(lines).toEqual([]);
    expect(errors).toHaveLength(4);
    expect(errors[0]).toMatch(/a\.drawml:2: 「web」のラベル.*Web.*Site/);
    expect(errors[1]).toMatch(/b\.drawml:2:6: /);
    expect(errors[2]).toContain('c.drawio');
    expect(errors[3]).toContain('3 件のうち 3 件');
    expect(all()).toEqual(before);
    expect(existsSync(at('state'))).toBe(false);
    expect(existsSync(at('docs/c.drawio'))).toBe(false);
  });

  // @verifies SPEC-CLI-010
  it('UT-CLI-15 check は、調べるものがなければ失敗にする', async () => {
    mkdirSync(at('empty'));
    write('only.drawio', '<mxfile/>');
    write('note.txt', '');
    for (const args of [[at('empty')], ['none.drawml'], ['only.drawio'], ['note.txt']]) {
      expect(await drawml('check', ...args), args[0]).toBe(1);
      expect(lines, args[0]).toEqual([]);
      expect(errors.length, args[0]).toBeGreaterThan(0);
    }
    expect(await drawml('check', '--no-make-room', 'only.drawio')).toBe(2);
  });

  const REQUIREMENTS = `R1 [速度] @requirement {
  id: REQ-1
  text: x
}
R2 [過熱] @requirement {
  id: REQ-2
  text: x
}
T1 [試験] @testCase

T1 -verify-> R1
`;

  // @verifies SPEC-CLI-014 SPEC-CLI-016
  it('UT-CLI-17 requirements は、図からもテキストからも同じ表を出し、何も書き換えない', async () => {
    write('a.drawml', REQUIREMENTS);
    expect(await drawml('requirements', 'a.drawml')).toBe(0);
    const table = lines;
    expect(table.join('\n').split('\n')).toEqual([
      '| 要求番号 | 要求名 | satisfy | verify |',
      '| --- | --- | --- | --- |',
      '| REQ-1 | 速度 | なし | T1 試験 |',
      '| REQ-2 | 過熱 | なし | なし |',
    ]);
    expect(existsSync(at('a.drawio'))).toBe(false);

    await drawml('apply', 'a.drawml');
    rmSync(at('state'), { recursive: true });
    rmSync(at('a.drawml'));
    const before = read('a.drawio');
    expect(await drawml('requirements', 'a.drawio')).toBe(0);
    expect(lines).toEqual(table);
    expect(errors).toEqual([]);
    expect(read('a.drawio')).toBe(before);
    expect(existsSync(at('a.drawml'))).toBe(false);
    expect(existsSync(at('state'))).toBe(false);

    expect(await drawml('requirements', '--require', 'verify', 'a.drawio')).toBe(1);
    expect(lines).toEqual(table);
    expect(errors).toEqual([
      `${at('a.drawio')}: 「REQ-2 過熱」に verify の相手がありません`,
      'drawml: 要求 2 件のうち 1 件に、必要な相手がありません',
    ]);
  });

  // @verifies SPEC-CLI-015
  it('UT-CLI-18 requirements は、フォルダの図とテキストを 1 度ずつ読み、どのファイルかを出す', async () => {
    mkdirSync(at('docs/sub'), { recursive: true });
    mkdirSync(at('docs/node_modules'));
    write('docs/a.drawml', REQUIREMENTS);
    write('docs/sub/b.drawml', REQUIREMENTS.replaceAll('REQ-', 'SUB-'));
    write('docs/node_modules/x.drawml', REQUIREMENTS);
    await drawml('apply', 'docs/a.drawml', 'docs/sub/b.drawml');
    // テキストのない図は図から読み、同じ名前の図が 2 つあれば、先に見る方だけを読む
    rmSync(at('docs/sub/b.drawml'));
    write('docs/sub/b.dio', read('docs/a.drawio'));
    const folder = at('docs');
    expect(await drawml('requirements', folder, 'docs/a.drawml')).toBe(0);
    const rows = lines.join('\n').split('\n');
    // Windows の一時フォルダは RUNNER~1 のような名前のことがあり、表では ~ の働きを止めて出す
    const shown = (name: string) => at(name).replaceAll('\\', '/').replaceAll('~', '\\~');
    expect(rows[0]).toBe('| ファイル | 要求番号 | 要求名 | satisfy | verify |');
    expect(rows.slice(2).map((r) => r.split(' | ').slice(0, 2))).toEqual([
      [`| ${shown('docs/a.drawml')}`, 'REQ-1'],
      [`| ${shown('docs/a.drawml')}`, 'REQ-2'],
      [`| ${shown('docs/sub/b.drawio')}`, 'SUB-1'],
      [`| ${shown('docs/sub/b.drawio')}`, 'SUB-2'],
    ]);
    // ファイルが 1 つしかなくても、フォルダならどのファイルかを出す
    expect(await drawml('requirements', at('docs/sub'))).toBe(0);
    expect(lines[0]).toContain('b.drawio');
  });

  // @verifies SPEC-CLI-016
  it('UT-CLI-19 requirements は、相手のない要求・要求のない図・読めないファイルで 1 を返す', async () => {
    write('a.drawml', `=== 駆動系\n${REQUIREMENTS}`);
    const both = ['--require', 'satisfy', '--require', 'verify'];
    expect(await drawml('requirements', ...both, 'a.drawml')).toBe(1);
    expect(errors).toEqual([
      `${at('a.drawml')}:2: 駆動系: 「REQ-1 速度」に satisfy の相手がありません`,
      `${at('a.drawml')}:6: 駆動系: 「REQ-2 過熱」に satisfy の相手がありません`,
      `${at('a.drawml')}:6: 駆動系: 「REQ-2 過熱」に verify の相手がありません`,
      'drawml: 要求 2 件のうち 2 件に、必要な相手がありません',
    ]);

    mkdirSync(at('empty'));
    write('plain.drawml', 'web [Web]\n');
    write('note.txt', '');
    for (const path of [at('empty'), 'plain.drawml', 'none.drawio', 'note.txt']) {
      expect(await drawml('requirements', path), path).toBe(1);
      expect(lines, path).toEqual([]);
      expect(errors, path).toHaveLength(1);
    }
    // 読めないファイルがあっても、残りは表に出す
    write('bad.drawml', 'b -> c\n');
    expect(await drawml('requirements', 'bad.drawml', 'a.drawml')).toBe(1);
    expect(errors[0]).toMatch(/bad\.drawml:1:1: /);
    expect(lines[0]).toContain('REQ-1');

    expect(await drawml('requirements', '--require', 'trace', 'a.drawml')).toBe(2);
    expect(await drawml('check', '--require', 'verify', 'a.drawml')).toBe(2);
  });

  // @verifies SPEC-CLI-004
  it('UT-CLI-10 記憶は、図の隣ではなく利用者のフォルダに置く', () => {
    expect(stateDir({ DRAWML_STATE_DIR: dir })).toBe(dir);
    expect(stateDir({ LOCALAPPDATA: dir }, 'win32')).toBe(at('drawml'));
    expect(stateDir({ XDG_STATE_HOME: dir }, 'linux')).toBe(at('drawml'));
    expect(stateDir({}, 'linux')).toMatch(/\.local.state.drawml$/);
    expect(stateDir({}, 'darwin')).toMatch(/Application Support.drawml$/);
  });
});

describe('見張り', () => {
  let watcher: Watcher | undefined;
  let done: string[] = [];
  let failed: string[] = [];
  const start = (...paths: string[]) => {
    done = [];
    failed = [];
    watcher = new Watcher(paths.map(at), memory(), {
      done: (f, o) =>
        done.push(...o.created, ...o.updated, ...o.errors.map((e) => `${f}:${e.line}`)),
      failed: (_, e) => failed.push(e.message),
    });
  };
  const until = (check: () => void) => vi.waitFor(check, { timeout: 5000 });
  const quiet = () => new Promise((r) => setTimeout(r, 500));
  afterEach(() => watcher?.close());

  // @verifies SPEC-CLI-005
  it('UT-CLI-11 どちらを保存してもそろえ、自分の書き込みでは動かない', async () => {
    mkdirSync(at('sub'));
    mkdirSync(at('node_modules'));
    start('');
    write('sub/a.drawml', 'web [Web]\ndb [DB]\n');
    await until(() => expect(read('sub/a.drawio')).toContain('value="DB"'));
    await quiet();
    expect(done).toEqual([at(join('sub', 'a.drawio'))]);
    editDiagram('Web', 'Site', 'sub/a.drawio');
    await until(() => expect(read('sub/a.drawml')).toBe('web [Site]\ndb [DB]\n'));
    write('sub/a.drawml', 'web [Site]\n');
    await until(() => expect(read('sub/a.drawio')).not.toContain('value="DB"'));
    await quiet();
    expect(done).toHaveLength(3);
    // 図のないフォルダや、部品のフォルダは見ない
    write('node_modules/x.drawml', 'a [A]\n');
    write('only.drawio', read('sub/a.drawio'));
    await quiet();
    expect(existsSync(at('node_modules/x.drawio'))).toBe(false);
    expect(existsSync(at('only.drawml'))).toBe(false);
    expect(failed).toEqual([]);
  });

  // @verifies SPEC-CLI-003 SPEC-CLI-005
  it('UT-CLI-12 書き間違い・空のファイル・消した図では、図を壊さない', async () => {
    write('a.drawml', 'web [Web]\ndb [DB]\n');
    await drawml('apply', 'a.drawml');
    const before = read('a.drawio');
    start('a.drawml');
    write('a.drawml', 'web [Web]\nweb -> none\n');
    await until(() => expect(done).toEqual([`${at('a.drawml')}:2`]));
    write('a.drawml', '');
    await quiet();
    expect(read('a.drawio')).toBe(before);
    write('a.drawml', 'web [Web]\ndb [DB]\n');
    await quiet();
    write('a.drawio', '<broken');
    await until(() => expect(failed).toHaveLength(1));
    expect(read('a.drawml')).toBe('web [Web]\ndb [DB]\n');
    rmSync(at('a.drawio'));
    await quiet();
    expect(existsSync(at('a.drawio'))).toBe(false);
    // 指定していないファイルは見ない
    write('b.drawml', 'b [B]\n');
    write('a.drawml', 'web [Web]\n');
    await until(() => expect(read('a.drawio')).toContain('value="Web"'));
    await quiet();
    expect(existsSync(at('b.drawio'))).toBe(false);
  });

  // @verifies SPEC-CLI-004 SPEC-CLI-005
  it('UT-CLI-13 記憶がなくても、始めたときにそろっていれば、消した図形は図からも消える', async () => {
    write('a.drawml', 'web [Web]\ndb [DB]\n');
    await drawml('apply', 'a.drawml');
    rmSync(at('state'), { recursive: true });
    start('');
    write('a.drawml', 'web [Web]\n');
    await until(() => expect(read('a.drawio')).not.toContain('value="DB"'));

    // そろっていなければ覚えず、保存した側を使う
    watcher?.close();
    rmSync(at('state'), { recursive: true });
    write('a.drawml', 'web [Mine]\n');
    start('');
    write('a.drawml', 'web [Mine 2]\n');
    await until(() => expect(read('a.drawio')).toContain('value="Mine 2"'));
    expect(read('a.drawml')).toBe('web [Mine 2]\n');
  });

  // @verifies SPEC-CLI-003 SPEC-PUL-010
  it('UT-CLI-16 見出しのないテキストにも、図を保存するだけで、足したページが出る', async () => {
    write('a.drawml', 'web [Web]\ndb [DB]\n');
    await drawml('apply', 'a.drawml');
    start('');
    const second = wrap(box('topic', 'Sub Topic')).match(/<diagram[\s\S]*<\/diagram>/)?.[0];
    const xml = read('a.drawio').replace(
      '</mxfile>',
      `${second?.replace('Page-1', 'Page-2')}</mxfile>`,
    );
    write('a.drawio', xml);
    const paged = '=== Page-1\nweb [Web]\ndb [DB]\n\n=== Page-2\ntopic [Sub Topic]\n';
    await until(() => expect(read('a.drawml')).toBe(paged));
    expect(read('a.drawio')).toBe(xml);

    // 記憶がなくても、最初のページがそろっていれば、消した図形は図からも消える
    watcher?.close();
    rmSync(at('state'), { recursive: true });
    write('a.drawml', 'web [Web]\ndb [DB]\n');
    start('');
    write('a.drawml', 'web [Web]\n');
    await until(() => expect(read('a.drawml')).toBe(paged.replace('db [DB]\n', '')));
    expect(read('a.drawio')).not.toContain('value="DB"');
  });
});
