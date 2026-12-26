import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync, deflateSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { draw, findApp } from '../../src/app/draw';
import { Memory } from '../../src/cli/memory';
import { run } from '../../src/cli/run';
import { Watcher } from '../../src/cli/watch';
import { type Picture, pictureOf } from '../../src/core/picture';
import { box, type Chunks, chunksIn, compress, header, pngOf, svgOf, wrap } from '../fixtures';

/** Draw.io のアプリの代わり。渡された図を絵にする。 */
const app = vi.hoisted(() => ({
  calls: [] as string[][],
  paint: undefined as ((source: string, args: string[]) => string | Buffer | undefined) | undefined,
}));
vi.mock('node:child_process', async () => {
  const { readFileSync: load, writeFileSync: save } = await import('node:fs');
  const start = (_: string, args: string[], options: { env: NodeJS.ProcessEnv }) => {
    app.calls.push(args);
    if ('ELECTRON_RUN_AS_NODE' in options.env) throw new Error('not an app');
    const made = app.paint?.(load(args.at(-1) as string, 'utf8'), args);
    if (made !== undefined) save(args[args.indexOf('-o') + 1] as string, made);
  };
  const { promisify } = await import('node:util');
  const execFile = Object.assign(() => {}, {
    [promisify.custom]: async (...args: Parameters<typeof start>) => start(...args),
  });
  return { execFile, execFileSync: start };
});

const DIAGRAM = wrap([box('web', 'Web & "R&amp;D"'), box('db', 'DB 日本', [300, 0])].join('\n'));
const labels = (source: string) =>
  [...source.matchAll(/ value="([^"]*)"/g)].map((m) => m[1]).join(',');
const drawnSvg = (source: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="99px"><g><text>${labels(source)}</text></g></svg>`;
const drawnPng = (source: string) =>
  pngOf([
    ['IHDR', header(2)],
    ['tEXt', 'Software\0app'],
    ['IDAT', Buffer.from(labels(source))],
    ['IEND', ''],
  ]);

const zipped = (key: string, file: string): Chunks[number] => [
  'zTXt',
  Buffer.concat([Buffer.from(`${key}\0\0`), deflateRawSync(encodeURIComponent(file))]),
];
const picture = (name: string) => pictureOf(name) as Picture;
const [svg, png] = [picture('a.drawio.svg'), picture('a.drawio.png')];
const latin = (chunks: Chunks) => pngOf(chunks).toString('latin1');

let dir = '';
let lines: string[] = [];
let errors: string[] = [];
const at = (name: string) => join(dir, name);
const read = (name: string) => readFileSync(at(name), 'utf8');
const write = (name: string, text: string | Buffer) => writeFileSync(at(name), text);
const memory = () => new Memory(at('state'));
function drawml(command: string, ...files: string[]): Promise<number> {
  lines = [];
  errors = [];
  const io = { out: (l: string) => lines.push(l), error: (l: string) => errors.push(l) };
  return run([command, ...files.map(at)], { ...io, version: '1', memory: memory() });
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'drawml-picture-'));
  app.calls = [];
  app.paint = (source, args) => (args.includes('svg') ? drawnSvg(source) : drawnPng(source));
  vi.stubEnv('DRAWML_DRAWIO', process.execPath);
  vi.stubEnv('ELECTRON_RUN_AS_NODE', '1');
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('図のデータを持つ画像', () => {
  // @verifies SPEC-PIC-001
  it('UT-PIC-01 SVG の図のデータを読み、データだけを差し替える', () => {
    const raw = svgOf(DIAGRAM, ' id="x"');
    expect(svg.read(raw)).toBe(DIAGRAM);
    const next = DIAGRAM.replace('DB', '$& "DB"\t<');
    const written = svg.write(raw, next);
    expect(svg.read(written)).toBe(next);
    const bare = (s: string) => s.replace(/ content="[^"]*"/, '');
    expect(bare(written)).toBe(bare(raw));
    // 書き方が違っても読める
    expect(svg.read(`<svg content='${encodeURIComponent(DIAGRAM)}'/>`)).toBe(DIAGRAM);
    for (const none of ['', '<svg width="1"/>', 'content="x"']) {
      expect(svg.read(none), none).toBeUndefined();
    }
  });

  // @verifies SPEC-PIC-001
  it('UT-PIC-02 PNG の図のデータを、どの書き方でも読み、データだけを差し替える', () => {
    const text = encodeURIComponent(DIAGRAM);
    const kinds: Chunks = [
      ['tEXt', `mxfile\0${text}`],
      zipped('mxfile', DIAGRAM),
      zipped('mxGraphModel', DIAGRAM),
      ['zTXt', Buffer.concat([Buffer.from('mxfile\0\0'), deflateSync(text)])],
    ];
    const next = DIAGRAM.replace('DB', '新しい DB');
    for (const chunk of kinds) {
      const rest: Chunks = [
        ['tEXt', 'Title\0My "mxfile"'],
        ['IDAT', '\x00\xff\r\n'],
        ['IEND', ''],
      ];
      const raw = latin([['IHDR', header(6)], chunk, ...rest]);
      expect(png.read(raw), chunk[0]).toBe(DIAGRAM);
      const written = png.write(raw, next);
      expect(png.read(written)).toBe(next);
      const chunks = chunksIn(Buffer.from(written, 'latin1'));
      expect(chunks.slice(2)).toEqual(rest);
      const nameOf = (data: string | Buffer) => data.toString('latin1').split('\0')[0];
      expect([chunks[1]?.[0], nameOf(chunks[1]?.[1] ?? '')]).toEqual([chunk[0], nameOf(chunk[1])]);
    }
    for (const none of ['', 'text', latin([['IHDR', header(6)]])]) {
      expect(png.read(none)).toBeUndefined();
    }
  });

  // @verifies SPEC-PIC-001
  it('UT-PIC-03 アプリが途中で切って書いた PNG も読み、正しい形に直して書く', () => {
    const whole = latin([
      ['IHDR', header(2)],
      zipped('mxGraphModel', DIAGRAM),
      ['IDAT', 'x'],
      ['IEND', ''],
    ]);
    const cut = whole.slice(0, -8);
    expect(png.read(cut)).toBe(DIAGRAM);
    const written = png.write(cut, DIAGRAM);
    expect(chunksIn(Buffer.from(written, 'latin1')).map(([type]) => type)).toEqual([
      'IHDR',
      'zTXt',
      'IDAT',
      'IEND',
    ]);
  });

  // @verifies SPEC-PIC-003
  it('UT-PIC-04 絵を差し替えても、SVG の属性と説明、PNG のほかの情報が残る', () => {
    const raw = svgOf(DIAGRAM, ' id="mine" class="wide"', '<title>構成図</title>');
    const made = svg.redraw(raw, drawnSvg(DIAGRAM), DIAGRAM);
    expect(made).toMatch(
      /^<svg [^>]*width="99px" id="mine" class="wide" content="[^"]*"><title>構成図<\/title><g>/,
    );
    expect(made).not.toContain('old');
    expect(svg.read(made)).toBe(DIAGRAM);

    const old: Chunks = [
      ['IHDR', header(6)],
      ['tEXt', 'Title\0mine'],
      zipped('mxfile', 'x'),
      ['tIME', 'abcdefg'],
      ['IDAT', 'old'],
      ['IEND', ''],
    ];
    const next = png.redraw(latin(old), drawnPng(DIAGRAM).toString('latin1'), DIAGRAM);
    const chunks = chunksIn(Buffer.from(next, 'latin1'));
    expect(chunks.map(([type]) => type)).toEqual(['IHDR', 'tEXt', 'zTXt', 'tIME', 'IDAT', 'IEND']);
    expect(chunks[1]?.[1]).toBe('Title\0mine');
    expect(png.read(next)).toBe(DIAGRAM);
  });

  // @verifies SPEC-PIC-003
  it('UT-PIC-05 背景の透明さと、暗い表示への対応を、元の画像に合わせて描く', () => {
    const scheme = (value: string) => svg.options(svgOf('', ` style="color-scheme: ${value};"`));
    expect(scheme('light dark')).toEqual(['--embed-svg-images', '--svg-theme', 'auto']);
    expect(scheme('dark').at(-1)).toBe('dark');
    expect(scheme('light').at(-1)).toBe('light');
    expect(svg.options(svgOf('')).at(-1)).toBe('light');
    expect(png.options(latin([['IHDR', header(6)]]))).toEqual(['--transparent']);
    expect(png.options(latin([['IHDR', header(2)]]))).toEqual([]);
  });

  // @verifies SPEC-PIC-004
  it('UT-PIC-06 アプリをいつもの場所から探し、指定した場所になければ、ほかを探さない', () => {
    const only = (path: string) => (p: string) => p.replaceAll('\\', '/') === path;
    const find = (path: string, platform: string, env = {}) =>
      findApp('', env, platform, only(path)).replaceAll('\\', '/');
    const windows = { ProgramFiles: 'C:/P', LOCALAPPDATA: 'C:/L' };
    for (const path of ['C:/P/draw.io/draw.io.exe', 'C:/L/Programs/draw.io/draw.io.exe']) {
      expect(find(path, 'win32', windows)).toBe(path);
    }
    const mac = '/Applications/draw.io.app/Contents/MacOS/draw.io';
    expect(find(mac, 'darwin')).toBe(mac);
    expect(find('/usr/bin/drawio', 'linux', { PATH: '/usr/bin' })).toBe('/usr/bin/drawio');
    expect(() => findApp('', {}, 'linux', () => false)).toThrow('drawml.drawioPath');
    expect(findApp('/x/app', {}, 'linux', only('/x/app'))).toBe('/x/app');
    expect(() => findApp('/y/app', windows, 'win32', only('C:/P/draw.io/draw.io.exe'))).toThrow(
      '/y/app',
    );
  });

  // @verifies SPEC-PIC-002
  it('UT-PIC-07 アプリが絵を描けなければ、理由を出し、一時ファイルを残さない', async () => {
    const raw = svgOf(DIAGRAM);
    const left = () => readdirSync(tmpdir()).filter((f) => f.startsWith('drawml-draw-'));
    const before = left();
    const made = await draw(svg, raw, DIAGRAM, 'app');
    expect(svg.read(made)).toBe(DIAGRAM);
    expect(made).not.toContain('old');
    const bad: (typeof app.paint)[] = [
      () => undefined,
      () => 'not a picture',
      () => {
        throw Object.assign(new Error('x'), { stderr: 'warning\nno display\n' });
      },
    ];
    for (const paint of bad) {
      app.paint = paint;
      await expect(draw(svg, raw, DIAGRAM, 'app')).rejects.toThrow('描き直せなかった');
    }
    await expect(draw(svg, raw, DIAGRAM, 'app')).rejects.toThrow('no display');
    await expect(draw(png, latin([['IHDR', header(2)]]), DIAGRAM, 'app')).rejects.toThrow();
    expect(left()).toEqual(before);
  });
});

describe('コマンドでの画像の図', () => {
  const pngFile = (file: string) =>
    pngOf([['IHDR', header(2)], zipped('mxGraphModel', file), ['IDAT', 'old'], ['IEND', '']]);
  const dataOf = (name: string) =>
    picture(name).read(readFileSync(at(name), picture(name).encoding)) as string;

  // @verifies SPEC-PIC-001 SPEC-PIC-002
  it.each([
    ['UT-PIC-08', 'a.drawio.svg', Buffer.from(svgOf(DIAGRAM))],
    ['UT-PIC-09', 'a.drawio.png', pngFile(compress(DIAGRAM))],
  ])(
    '%s %s からテキストを作り、テキストを保存すると、データと絵の両方が変わる',
    async (_, name, raw) => {
      write(name, raw);
      expect(await drawml('extract', name)).toBe(0);
      expect(read('a.drawml')).toContain('db  [DB 日本]');
      expect(readFileSync(at(name)).equals(raw)).toBe(true);
      expect(await drawml('check', 'a.drawml')).toBe(0);
      expect(app.calls).toEqual([]);

      write('a.drawml', read('a.drawml').replace('[DB 日本]', '[Aurora]'));
      expect(await drawml('check', name)).toBe(1);
      expect(await drawml('apply', 'a.drawml')).toBe(0);
      expect(lines).toEqual([`${at(name)} を更新しました`]);
      expect(app.calls).toHaveLength(1);
      expect(dataOf(name)).toContain('value="Aurora"');
      const drawn = readFileSync(at(name), 'latin1').replace(/ content="[^"]*"/, '');
      expect(drawn).toContain('Aurora');
      expect(drawn).not.toContain('old');
      expect(await drawml('check', '')).toBe(0);
      expect(await drawml('apply', 'a.drawml')).toBe(0);
      expect(app.calls).toHaveLength(1);
      expect(existsSync(at('a.drawio'))).toBe(false);
    },
  );

  // @verifies SPEC-PIC-002 SPEC-PIC-004
  it('UT-PIC-10 アプリがなければ、読むことと id の付け替えだけを行い、絵が変わる変更は何も書かない', async () => {
    vi.stubEnv('DRAWML_DRAWIO', at('none.exe'));
    const id = 'sXNEuQ7bPq2LhK0aWzTd-1';
    write('a.drawio.svg', svgOf(DIAGRAM.replace('id="web"', `id="${id}"`)));
    expect(await drawml('extract', 'a.drawio.svg')).toBe(0);
    expect(dataOf('a.drawio.svg')).not.toContain(id);
    expect(read('a.drawio.svg')).toContain('<text>old</text>');

    // 図で足した図形の取り込み
    const added = dataOf('a.drawio.svg').replace(
      '</root>',
      `${box('sXNEuQ7bPq2LhK0aWzTd-9', 'Queue', [600, 0])}</root>`,
    );
    write('a.drawio.svg', svgOf(added));
    expect(await drawml('apply', 'a.drawml')).toBe(0);
    expect(read('a.drawml')).toContain('[Queue]');

    const text = read('a.drawml').replace('[DB 日本]', '[Aurora]');
    write('a.drawml', text);
    const before = read('a.drawio.svg');
    for (const command of ['apply', 'arrange']) {
      expect(await drawml(command, 'a.drawml'), command).toBe(1);
      expect(errors[0]).toContain('none.exe');
      expect([read('a.drawml'), read('a.drawio.svg')]).toEqual([text, before]);
    }
    // アプリを入れれば、続きからそろう
    vi.stubEnv('DRAWML_DRAWIO', process.execPath);
    expect(await drawml('apply', 'a.drawml')).toBe(0);
    expect(dataOf('a.drawio.svg')).toContain('value="Aurora"');
  });

  // @verifies SPEC-PIC-001
  it('UT-PIC-11 図のデータがない画像と、名前の違う画像は、理由を出して書き換えない', async () => {
    const files = { 'a.drawio.svg': '<svg/>', 'b.drawio.png': 'x', 'c.drawio.svg': '' };
    for (const [name, raw] of Object.entries(files)) {
      write(name, raw);
      write(name.replace(/\..*/, '.drawml'), 'a [A]\n');
      for (const command of ['apply', 'check', 'reroute', 'undo']) {
        expect(await drawml(command, name.replace(/\..*/, '.drawml')), command).toBe(1);
      }
      expect(await drawml('extract', name)).toBe(1);
      expect(errors[0]).toContain('コピーを含める');
      expect(read(name)).toBe(raw);
    }
    write('d.svg', svgOf(DIAGRAM));
    expect(await drawml('extract', 'd.svg')).toBe(1);
    expect(errors[0]).toContain('.drawio.svg');
  });

  // @verifies SPEC-PIC-005
  it('UT-PIC-12 同じ名前の図がいくつもあれば、.drawio を先に見て、ほかの図は変えない', async () => {
    write('a.drawml', 'web [Web]\n');
    await drawml('apply', 'a.drawml');
    expect(existsSync(at('a.drawio'))).toBe(true);
    const raw = svgOf(DIAGRAM);
    write('a.drawio.svg', raw);
    write('a.drawml', 'web [Site]\n');
    expect(await drawml('apply', 'a.drawml')).toBe(0);
    expect(read('a.drawio')).toContain('value="Site"');
    expect(read('a.drawio.svg')).toBe(raw);
    expect(app.calls).toEqual([]);

    rmSync(at('a.drawml'));
    expect(await drawml('extract', 'a.drawio.svg')).toBe(1);
    expect(errors[0]).toContain(at('a.drawio'));
    expect(existsSync(at('a.drawml'))).toBe(false);

    write('b.drawio.png', pngFile(DIAGRAM));
    write('b.drawio.svg', raw);
    expect(await drawml('extract', 'b.drawio.png')).toBe(1);
    expect(await drawml('extract', 'b.drawio.svg')).toBe(0);
  });

  // @verifies SPEC-PIC-001 SPEC-PIC-002
  it('UT-PIC-13 PNG の図も並べ直し、undo で 1 バイトも違わずに戻せる', async () => {
    const messy = wrap([box('a', 'A', [333, 777]), box('b', 'B', [15, 90])].join('\n'));
    const raw = pngFile(messy);
    write('a.drawio.png', raw);
    expect(await drawml('arrange', 'a.drawio.png')).toBe(0);
    expect(dataOf('a.drawio.png')).not.toContain('x="333"');
    expect(app.calls).toHaveLength(1);
    expect(await drawml('undo', 'a.drawio.png')).toBe(0);
    expect(readFileSync(at('a.drawio.png')).equals(raw)).toBe(true);
  });

  // @verifies SPEC-PIC-001 SPEC-PIC-002
  it('UT-PIC-14 見張っている間は、画像とテキストのどちらを保存してもそろう', async () => {
    write('a.drawio.svg', svgOf(DIAGRAM));
    await drawml('extract', 'a.drawio.svg');
    const failed: string[] = [];
    const watcher = new Watcher([dir], memory(), {
      done: () => {},
      failed: (_, e) => failed.push(e.message),
    });
    try {
      const edited = svgOf(DIAGRAM.replace('DB 日本', 'Aurora'));
      write('a.drawio.svg', edited);
      const until = (check: () => void) => vi.waitFor(check, { timeout: 5000 });
      await until(() => expect(read('a.drawml')).toContain('[Aurora]'));
      expect(read('a.drawio.svg')).toBe(edited);
      write('a.drawml', read('a.drawml').replace('[Aurora]', '[Redis]'));
      await until(() => expect(read('a.drawio.svg')).toMatch(/<text>[^<]*Redis<\/text>/));
      const { mtimeMs } = statSync(at('a.drawio.svg'));
      await new Promise((r) => setTimeout(r, 500));
      expect(statSync(at('a.drawio.svg')).mtimeMs).toBe(mtimeMs);
      expect([app.calls.length, failed]).toEqual([1, []]);
    } finally {
      watcher.close();
    }
  });
});
