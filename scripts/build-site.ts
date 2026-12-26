// 文書サイトを _site に作る。テストの結果は、先に npm run site:test で出しておく
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { type Coverage, type Result, renderSite } from './site.ts';
import { readGroups, readTests, readTraces } from './trace.ts';

const OUT = '_site';
const read = (path: string) => readFileSync(path, 'utf8');
const json = (path: string) => (existsSync(path) ? JSON.parse(read(path)) : undefined);

function readResults(): Map<string, Result> {
  const results = new Map<string, Result>();
  const add = (id: string, isPassed: boolean) => {
    // 同じ ID の繰り返しテストは、1 つでも失敗なら失敗
    if (results.get(id) !== 'failed') results.set(id, isPassed ? 'passed' : 'failed');
  };
  type Report = { testResults: { assertionResults: { title: string; status: string }[] }[] };
  const report = json('results/vitest.json') as Report | undefined;
  for (const { title, status } of report?.testResults.flatMap((f) => f.assertionResults) ?? []) {
    if (status !== 'passed' && status !== 'failed') continue;
    add(title.split(' ')[0] as string, status === 'passed');
  }
  const vscode = json('results/vscode.json') as Record<string, Result> | undefined;
  for (const [id, result] of Object.entries(vscode ?? {})) add(id, result === 'passed');
  return results;
}

function readCoverage(): Coverage[] {
  type Row = Record<'lines' | 'branches' | 'functions', { pct: number }>;
  const summary = (json('coverage/coverage-summary.json') ?? {}) as Record<string, Row>;
  return Object.entries(summary).map(([path, row]) => ({
    path: path.replaceAll('\\', '/').replace(/^.*\/(src\/)/, '$1'),
    lines: row.lines.pct,
    branches: row.branches.pct,
    functions: row.functions.pct,
  }));
}

const doc = (path: string) => ({ en: read(`${path}.md`), ja: read(`${path}.ja.md`) });

const pages = renderSite({
  groups: readGroups(),
  traces: readTraces(),
  tests: readTests(),
  results: readResults(),
  coverage: readCoverage(),
  docs: {
    syntax: doc('docs/syntax'),
    architecture: doc('docs/design/architecture'),
    testDesign: doc('docs/design/test-design'),
    glossary: doc('GLOSSARY'),
  },
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  version: JSON.parse(read('package.json')).version,
  date: new Date().toISOString().slice(0, 10),
});

rmSync(OUT, { recursive: true, force: true });
mkdirSync(`${OUT}/ja`, { recursive: true });
for (const [path, html] of pages) writeFileSync(`${OUT}/${path}`, html);
cpSync('scripts/site.css', `${OUT}/style.css`);
cpSync('docs/images/icon.svg', `${OUT}/icon.svg`);
cpSync('docs/images/demo.gif', `${OUT}/demo.gif`);
if (existsSync('coverage')) cpSync('coverage', `${OUT}/coverage`, { recursive: true });
console.log(`${OUT}: ${pages.size} pages`);
