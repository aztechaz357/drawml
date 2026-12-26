import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Memory } from '../../src/cli/memory';
import { run } from '../../src/cli/run';
import { rearrangeBook, rerouteBook } from '../../src/core/pages';
import { box, line, wrap } from '../fixtures';

let dir = '';
let lines: string[] = [];
let errors: string[] = [];
const at = (name: string) => join(dir, name);
const read = (name: string) => readFileSync(at(name), 'utf8');
const write = (name: string, text: string) => writeFileSync(at(name), text);

function drawml(...args: string[]): Promise<number> {
  lines = [];
  errors = [];
  return run(
    args.map((a) => (/\.\w+$/.test(a) && !isAbsolute(a) ? at(a) : a)),
    {
      out: (l) => lines.push(l),
      error: (l) => errors.push(l),
      version: '1.2.3',
      memory: new Memory(at('state')),
    },
  );
}

/** a から b への線が、間にある wall の上を通る図。 */
const boxes = [box('a', 'A', [0, 100]), box('wall', 'Wall', [240, 100]), box('b', 'B', [480, 100])];
const straight = line('e', 'a', 'b', 'SQL').replace(/\s*<Array[\s\S]*<\/Array>/, '');
const crossing = wrap([...boxes, straight].join('\n'));
const curved = wrap(
  [...boxes, straight.replace('edgeStyle=orthogonalEdgeStyle;', 'curved=1;')].join('\n'),
);
/** ばらばらに置いた図。 */
const messy = wrap([box('a', 'A', [333, 777]), box('b', 'B', [15, 90])].join('\n'));

const pageOf = (xml: string, name: string) =>
  xml.slice(xml.indexOf('<diagram'), xml.indexOf('</mxfile>')).trim().replace('Page-1', name);
const book = (...names: string[]) =>
  `<mxfile>${names.map((n) => pageOf(messy, n).replace('id="p1"', `id="${n}-id"`)).join('')}</mxfile>`;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'drawml-tidy-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

describe('コマンドでの引き直しと並べ直し', () => {
  // @verifies SPEC-CLI-011
  it('UT-TDY-01 reroute は、VS Code のコマンドと同じように引き直し、数を出す', async () => {
    write('a.drawio', crossing);
    expect(await drawml('reroute', 'a.drawio')).toBe(0);
    expect(read('a.drawio')).toBe(rerouteBook(crossing).xml);
    expect(read('a.drawio')).not.toBe(crossing);
    expect(lines[0]).toContain('1 本');
    expect(lines[1]).toContain(`drawml undo "${at('a.drawio')}"`);
    expect(errors).toEqual([]);

    // 引き直せない線は、残った数を知らせる
    write('c.drawio', curved);
    expect(await drawml('reroute', 'c.drawio')).toBe(0);
    expect(read('c.drawio')).toBe(curved);
    expect(lines).toEqual([]);
    expect(errors[0]).toContain('1 本残っています');
  });

  // @verifies SPEC-CLI-012
  it('UT-TDY-02 arrange は、VS Code のコマンドと同じように、選んだページだけを並べ直す', async () => {
    write('a.drawio', messy);
    expect(await drawml('arrange', 'a.drawio')).toBe(0);
    expect(read('a.drawio')).toBe(rearrangeBook(messy, 0));
    expect(read('a.drawio')).not.toBe(messy);

    const two = book('概要', '全体');
    for (const page of ['全体', '2']) {
      write('b.drawio', two);
      expect(await drawml('arrange', 'b.drawio', '--page', page)).toBe(0);
      expect(read('b.drawio'), page).toBe(rearrangeBook(two, 1));
      expect(read('b.drawio')).toContain(pageOf(messy, '概要').replace('id="p1"', 'id="概要-id"'));
    }
    // 番号のような名前のページは、名前を先に見る
    const numbered = book('2', '1');
    write('n.drawio', numbered);
    await drawml('arrange', 'n.drawio', '--page', '2');
    expect(read('n.drawio')).toBe(rearrangeBook(numbered, 0));
  });

  // @verifies SPEC-CLI-012
  it('UT-TDY-03 ページが 1 つに決まらなければ、名前を並べて 2 で終わり、どのファイルも書き換えない', async () => {
    const same = book('図', '図');
    write('one.drawio', messy);
    write('two.drawio', same);
    for (const option of [
      [],
      ['--page', '図'],
      ['--page', 'ない'],
      ['--page', '3'],
      ['--page', '0'],
    ]) {
      // one.drawio は、指定がなければ 1 つに決まるが、two.drawio が決まらないので書かない
      expect(await drawml('arrange', 'one.drawio', 'two.drawio', ...option), option.join()).toBe(2);
      expect(errors.join('\n')).toContain('--page');
      expect(errors.slice(-2)).toEqual(['  1: 図', '  2: 図']);
      expect(lines).toEqual([]);
      expect([read('one.drawio'), read('two.drawio')]).toEqual([messy, same]);
    }
    expect(existsSync(at('state'))).toBe(false);
  });

  // @verifies SPEC-CLI-011 SPEC-CLI-012 SPEC-CLI-013
  it('UT-TDY-04 テキストを指定すると同じ名前の図に働き、テキストは変えない', async () => {
    write('a.drawml', 'a [A]\nb [B]\n');
    write('a.dio', `\uFEFF${messy}`);
    expect(await drawml('arrange', 'a.drawml')).toBe(0);
    expect(read('a.dio')).toBe(`\uFEFF${rearrangeBook(messy, 0)}`);
    expect(await drawml('check', 'a.drawml')).toBe(0);
    expect(await drawml('undo', 'a.drawml')).toBe(0);
    expect(read('a.dio')).toBe(`\uFEFF${messy}`);
    expect(read('a.drawml')).toBe('a [A]\nb [B]\n');
    write('r.drawml', 'a [A]\n');
    write('r.drawio', crossing);
    expect(await drawml('reroute', 'r.drawml')).toBe(0);
    expect(read('r.drawio')).toBe(rerouteBook(crossing).xml);
  });

  // @verifies SPEC-CLI-011 SPEC-CLI-012
  it('UT-TDY-05 変えるところがなければ、ファイルに書かない', async () => {
    write('a.drawio', messy);
    await drawml('arrange', 'a.drawio');
    const old = new Date(2020, 0, 1);
    utimesSync(at('a.drawio'), old, old);
    for (const command of ['arrange', 'reroute']) {
      expect(await drawml(command, 'a.drawio')).toBe(0);
      expect(lines).toHaveLength(1);
      expect(statSync(at('a.drawio')).mtimeMs, command).toBe(old.getTime());
    }
    // 何も変えなかった実行では、戻せる中身も消えない
    expect(await drawml('undo', 'a.drawio')).toBe(0);
    expect(read('a.drawio')).toBe(messy);
  });

  // @verifies SPEC-CLI-013
  it('UT-TDY-06 undo は最後の 1 回を戻し、その後に変わった図は戻さない', async () => {
    write('a.drawio', messy);
    expect(await drawml('undo', 'a.drawio')).toBe(1);
    await drawml('arrange', 'a.drawio');
    // 図の隣には、ファイルを増やさない
    expect(readdirSync(dir).sort()).toEqual(['a.drawio', 'state']);
    const arranged = read('a.drawio');
    const edited = arranged.replace('value="A"', 'value="A2"');
    write('a.drawio', edited);
    expect(await drawml('undo', 'a.drawio')).toBe(1);
    expect(read('a.drawio')).toBe(edited);
    write('a.drawio', arranged);
    expect(await drawml('undo', 'a.drawio')).toBe(0);
    expect(read('a.drawio')).toBe(messy);
    expect(await drawml('undo', 'a.drawio')).toBe(1);
    expect(read('a.drawio')).toBe(messy);
  });

  // @verifies SPEC-CLI-006 SPEC-CLI-011 SPEC-CLI-012 SPEC-CLI-013
  it('UT-TDY-07 使い方の間違いは 2、ファイルの間違いは 1 で終わり、残りのファイルは続ける', async () => {
    write('broken.drawio', 'not xml');
    write('alone.drawml', 'a [A]\n');
    write('a.txt', '');
    for (const command of ['reroute', 'arrange', 'undo']) {
      expect(await drawml(command)).toBe(2);
      expect(await drawml(command, '--force', 'a.drawio')).toBe(2);
      for (const file of ['none.drawio', 'alone.drawml', 'a.txt', 'broken.drawio']) {
        expect(await drawml(command, file), `${command} ${file}`).toBe(1);
        expect(errors).toHaveLength(1);
      }
      expect(read('broken.drawio')).toBe('not xml');
    }
    expect(existsSync(at('alone.drawio'))).toBe(false);
    expect(await drawml('reroute', '--page', '1', 'broken.drawio')).toBe(2);
    write('a.drawio', messy);
    expect(await drawml('arrange', 'none.drawio', 'a.drawio')).toBe(1);
    expect(read('a.drawio')).toBe(rearrangeBook(messy, 0));
  });
});
