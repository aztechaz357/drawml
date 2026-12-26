import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderSite, type SiteInput } from '../../scripts/site';
import { readGroups, readTests, readTraces } from '../../scripts/trace';
import { ICONS } from '../../src/core/icons';
import { SHAPES } from '../../src/core/model';

const read = (path: string) => readFileSync(path, 'utf8');
const doc = (path: string) => ({ en: read(`${path}.md`), ja: read(`${path}.ja.md`) });
const input: SiteInput = {
  groups: readGroups(),
  traces: readTraces(),
  tests: readTests(),
  results: new Map([
    ['UT-DSL-01', 'passed'],
    ['UT-DSL-02', 'failed'],
  ]),
  coverage: [{ path: 'total', lines: 98.76, branches: 90, functions: 99 }],
  docs: {
    syntax: doc('docs/syntax'),
    architecture: doc('docs/design/architecture'),
    testDesign: doc('docs/design/test-design'),
    glossary: doc('GLOSSARY'),
  },
  commit: '0123456789',
  version: '1.2.3',
  date: '2026-01-01',
};

describe('文書サイト', () => {
  const pages = renderSite(input);
  const page = (path: string) => pages.get(path) as string;

  // @verifies SPEC-DEV-003
  it('SA-12 すべての文書が両方の言語にあり、サイトの中のリンクが切れていない', () => {
    const names = ['index', 'requirements', 'architecture', 'tests', 'traceability', 'coverage'];
    for (const name of [...names, 'syntax', 'shapes', 'glossary']) {
      const [en, ja] = [page(`${name}.html`), page(`ja/${name}.html`)];
      expect(en).toContain(`href="ja/${name}.html" lang="ja"`);
      expect(ja).toContain(`href="../${name}.html" lang="en"`);
      // 言語の切り替えのほかに、英語のページに日本語が残っていない
      const body = en.replace(/<div class="lang">.*<\/div>/, '');
      expect(body.match(/.*[\u3040-\u30ff\u4e00-\u9fff].*/)?.[0], name).toBeUndefined();
      const rows = (html: string) => html.match(/<(h[123]|tr)\b/g)?.length;
      expect(rows(ja), name).toBe(rows(en));
    }
    const assets = ['style.css', 'icon.svg', 'demo.gif', 'coverage/index.html'];
    for (const [path, html] of pages) {
      for (const [, href] of html.matchAll(/(?:href|src)="(?!https?:)([^"]*)"/g)) {
        const url = new URL(href as string, `http://x/${path}`);
        const target = url.pathname.slice(1);
        if (assets.includes(target)) continue;
        expect(pages.has(target), `${path} → ${href}`).toBe(true);
        const id = decodeURIComponent(url.hash.slice(1));
        if (id) expect(page(target).includes(`id="${id}"`), `${path} → ${href}`).toBe(true);
      }
    }
  });

  // @verifies SPEC-DEV-004
  it('SA-13 テストの結果を出し、実行していないテストは未実行と示す', () => {
    const row = (path: string, id: string) =>
      new RegExp(`<tr id="${id}">.*?</tr>`, 's').exec(page(path))?.[0];
    expect(row('tests.html', 'UT-DSL-01')).toContain('Passed');
    expect(row('tests.html', 'UT-DSL-02')).toContain('Failed');
    expect(row('tests.html', 'SIT-05')).toContain('Not run');
    expect(row('ja/tests.html', 'SIT-05')).toContain('未実行');
    expect(page('coverage.html')).toContain('98.7%');
  });

  // @verifies SPEC-DEV-003
  it('SA-14 main に push するたびに、サイトを作って公開する', () => {
    const workflow = read('.github/workflows/pages.yml');
    expect(workflow).toMatch(/push:\s+branches: \[main\]/);
    for (const step of ['run site:test', 'run test:vscode', 'run site\n', 'deploy-pages']) {
      expect(workflow).toContain(step);
    }
  });

  // @verifies SPEC-DEV-006
  it('SA-16 使える形とアイコンの名前が、すべて載っている', () => {
    for (const path of ['shapes.html', 'ja/shapes.html']) {
      const names = new Set([...page(path).matchAll(/<code>@([\w.]+)<\/code>/g)].map((m) => m[1]));
      for (const name of [...SHAPES, ...ICONS.map((i) => i.name)]) {
        expect(names.has(name), name).toBe(true);
      }
    }
  });

  // @verifies SPEC-DEV-009
  it('SA-22 文法のページと README の一覧がそろい、README からのリンクが切れていない', () => {
    const site = 'https://aztechaz357.github.io/drawml/';
    for (const [lang, suffix] of [
      ['', ''],
      ['ja/', '.ja'],
    ]) {
      const path = `${lang}syntax.html`;
      const readme = read(`README${suffix}.md`);
      const table = (text: string) =>
        /(?:^\|.*\n)+/m.exec(text.slice(text.search(/^## (Syntax|書き方|Overview|一覧)$/m)))?.[0];
      // 桁そろえの空白と罫線の長さは、比べない
      const plain = (s = '') => s.replace(/ +\|/g, ' |').replace(/-{3,}/g, '---');
      const overview = table(read(`docs/syntax${suffix}.md`));
      expect(overview?.split('\n').length).toBeGreaterThan(10);
      expect(plain(table(readme)?.replaceAll(`${site}${path}#`, '#'))).toBe(plain(overview));
      const links = [
        ...readme.matchAll(/\]\(https:\/\/aztechaz357\.github\.io\/drawml\/([^)]+)\)/g),
      ];
      expect(links.some(([, to]) => to === path)).toBe(true);
      for (const [, to = ''] of links) {
        const [target = '', id] = to.split('#');
        expect(pages.has(target), to).toBe(true);
        if (id) expect(page(target).includes(`id="${id}"`), to).toBe(true);
      }
    }
  });

  // @verifies SPEC-DEV-005
  it('SA-15 使い方の GIF を、README とサイトに載せる', () => {
    expect(existsSync('docs/images/demo.gif')).toBe(true);
    expect(readFileSync('docs/images/demo.gif').toString('latin1', 0, 4)).toBe('GIF8');
    for (const path of ['README.md', 'README.ja.md']) {
      expect(read(path), path).toContain('](docs/images/demo.gif)');
    }
    expect(page('index.html')).toContain('src="demo.gif"');
    expect(page('ja/index.html')).toContain('src="../demo.gif"');
  });
});
