// 文書サイトのページを作る。ファイルの読み書きは build-site.ts が行う
import { marked } from 'marked';
import { ICONS } from '../src/core/icons.ts';
import { DFD, SHAPES } from '../src/core/model.ts';
import type { Group, Lang, Place, Spec, TestCase, Text, Trace } from './trace.ts';

export type Result = 'passed' | 'failed';
export interface Coverage {
  path: string;
  lines: number;
  branches: number;
  functions: number;
}
export interface SiteInput {
  groups: Group[];
  traces: Trace[];
  tests: TestCase[];
  results: Map<string, Result>;
  coverage: Coverage[];
  /** 文書の Markdown。 */
  docs: Record<'syntax' | 'architecture' | 'testDesign' | 'glossary', Text>;
  /** リンク先のソースの版。 */
  commit: string;
  version: string;
  date: string;
}

const REPO = 'https://github.com/aztechaz357/drawml';
const NAV = {
  index: { en: 'Overview', ja: '概要' },
  syntax: { en: 'Syntax', ja: '文法' },
  requirements: { en: 'Requirements', ja: '要求仕様書' },
  architecture: { en: 'Architecture', ja: 'アーキテクチャ設計書' },
  tests: { en: 'Tests', ja: 'テスト仕様書' },
  traceability: { en: 'Traceability', ja: 'トレーサビリティ' },
  coverage: { en: 'Coverage', ja: 'カバレッジ' },
  shapes: { en: 'Shapes', ja: '形の一覧' },
  glossary: { en: 'Glossary', ja: '用語集' },
} satisfies Record<string, Text>;
type Page = keyof typeof NAV;

const LEVELS: Record<string, Text> = {
  UT: { en: 'Component', ja: 'コンポーネント' },
  SIT: { en: 'System integration', ja: 'システム統合' },
  AT: { en: 'Acceptance', ja: '受け入れ' },
  SA: { en: 'Static check', ja: '静的な検査' },
};
const levelOf = (id: string) => id.split('-')[0] as string;

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const cells = (tag: 'td' | 'th', values: (string | number)[]) =>
  values.map((v) => `<${tag}>${v}</${tag}>`).join('');
const table = (head: string[], rows: string[], attrs = '') =>
  `<div class="scroll"><table${attrs}><thead><tr>${cells('th', head)}</tr></thead><tbody>${rows.join('\n')}</tbody></table></div>`;
const percent = (n: number) => `${(Math.floor(n * 10) / 10).toFixed(1)}%`;

// @trace SPEC-DEV-003
export function renderSite(input: SiteInput): Map<string, string> {
  const pages = new Map<string, string>();
  for (const lang of ['en', 'ja'] as const) {
    const renderer = new Renderer(input, lang);
    const prefix = lang === 'ja' ? 'ja/' : '';
    for (const page of Object.keys(NAV) as Page[]) {
      pages.set(`${prefix}${page}.html`, renderer.page(page));
    }
  }
  return pages;
}

class Renderer {
  private readonly input: SiteInput;
  private readonly lang: Lang;
  private readonly root: string;
  private readonly specs: Spec[];

  constructor(input: SiteInput, lang: Lang) {
    this.input = input;
    this.lang = lang;
    this.root = lang === 'ja' ? '../' : '';
    this.specs = input.groups.flatMap((g) => g.requirements).flatMap((r) => r.specs);
  }

  page(name: Page): string {
    const body = this[name]();
    const { lang, root, input } = this;
    const toc = [...body.matchAll(/<h([23]) id="([^"]+)">(.*?)<\/h\1>/g)].map(
      ([, level, id, text]) =>
        `<li class="h${level}"><a href="#${id}">${(text ?? '').replace(/<[^>]+>/g, '')}</a></li>`,
    );
    const switchTo = (l: Lang, label: string) => {
      const href = l === lang ? '#' : `${root}${l === 'ja' ? 'ja/' : ''}${name}.html`;
      const current = l === lang ? ' aria-current="true"' : '';
      return `<a href="${href}" lang="${l}"${current}>${label}</a>`;
    };
    const nav = Object.entries(NAV).map(([key, label]) => {
      const current = key === name ? ' aria-current="page"' : '';
      return `<a href="${key}.html"${current}>${label[lang]}</a>`;
    });
    const title =
      name === 'index'
        ? this.say(
            'drawml – Edit Draw.io Diagrams as Text',
            'drawml – Draw.io の図をテキストで編集',
          )
        : `${NAV[name][lang]} – drawml`;
    return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="icon" href="${root}icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${root}style.css">
</head>
<body class="${name}">
<header>
<a class="brand" href="index.html">drawml</a>
<nav aria-label="${this.say('Documents', '文書')}">${nav.join('')}</nav>
<div class="lang">${switchTo('en', 'English')}${switchTo('ja', '日本語')}</div>
</header>
<div class="layout">
${name !== 'index' && toc.length > 2 ? `<aside><ul>${toc.join('')}</ul></aside>` : ''}
<main>
${body}
</main>
</div>
<footer>${this.say('Built from', '元の版:')} <a href="${REPO}/tree/${input.commit}">v${input.version} (${input.commit.slice(0, 7)})</a>, ${input.date}</footer>
${body.includes('class="mermaid"') ? MERMAID : ''}
</body>
</html>
`;
  }

  private say(en: string, ja: string): string {
    return this.lang === 'ja' ? ja : en;
  }
  private text(text: Text): string {
    return esc(text[this.lang]);
  }
  private source({ path, line }: Place, label: string): string {
    return `<a class="source" href="${REPO}/blob/${this.input.commit}/${path}#L${line}">${esc(label)}</a>`;
  }
  private specLink(id: string): string {
    return `<a class="id" href="requirements.html#${id}">${id}</a>`;
  }
  private testLink(id: string): string {
    return `<a class="id" href="tests.html#${id}">${id}</a>`;
  }
  // @trace SPEC-DEV-004
  private result(id: string): string {
    const result = this.input.results.get(id);
    const chip = (kind: string, label: string) => `<span class="chip ${kind}">${label}</span>`;
    if (result === 'passed') return chip('passed', this.say('Passed', '合格'));
    if (result === 'failed') return chip('failed', this.say('Failed', '失敗'));
    return chip('unknown', this.say('Not run', '未実行'));
  }
  private counts(tests: TestCase[]) {
    const count = (r: Result | undefined) =>
      tests.filter((t) => this.input.results.get(t.id) === r).length;
    return { passed: count('passed'), failed: count('failed'), notRun: count(undefined) };
  }

  /** folder は、文書のあるフォルダ。中のリンクの起点になる。 */
  private markdown(text: string, folder = 'docs/design'): string {
    const used = new Set<string>();
    const html = marked
      .parse(text, { async: false })
      .replace(/<h([23])>(.*?)<\/h\1>/g, (_, level: string, inner: string) => {
        const base = inner
          .replace(/<[^>]+>|&\w+;/g, '')
          .trim()
          // GitHub と同じ付け方。どちらで開いても、ページの中のリンクが働く
          .toLowerCase()
          .replace(/[^\p{L}\p{N}\s_-]/gu, '')
          .replace(/\s/g, '-');
        let id = base;
        for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
        used.add(id);
        return `<h${level} id="${id}">${inner}</h${level}>`;
      })
      .replace(
        /<pre><code class="language-mermaid">([\s\S]*?)<\/code><\/pre>/g,
        (_, code: string) => `<pre class="mermaid">${code}</pre>`,
      )
      .replaceAll('<table>', '<div class="scroll"><table>')
      .replaceAll('</table>', '</table></div>');
    // リポジトリの中へのリンクは、GitHub に向ける
    return html.replace(/href="(?!https?:|#)([^"]+)"/g, (_, href: string) => {
      const url = new URL(href, `${REPO}/blob/main/${folder}/`);
      return `href="${url}"`;
    });
  }

  private index(): string {
    const { tests, coverage } = this.input;
    const { passed, failed, notRun } = this.counts(tests);
    const total = coverage.find((c) => c.path === 'total');
    const stat = (page: Page, value: string, label: string) =>
      `<a href="${page}.html"><strong>${value}</strong><span>${label}</span></a>`;
    const card = (page: Page, en: string, ja: string) =>
      `<li><a href="${page}.html">${NAV[page][this.lang]}</a><p>${this.say(en, ja)}</p></li>`;
    const readme = `${REPO}/blob/main/README${this.say('', '.ja')}.md`;
    return `<section class="hero">
<h1>${this.say('Edit Draw.io diagrams as text', 'Draw.io の図を、テキストで編集する')}</h1>
<p>${this.say(
      'Write only the structure and labels in a short text file. Save either side in VS Code, and only what you changed goes to the other. Positions, colors and line routing stay as they are.',
      '構造とラベルだけを、短いテキストで書きます。VS Code でどちらを保存しても、変えたところだけが相手に入ります。座標・色・線の曲がりは、そのまま残ります。',
    )}</p>
<p class="actions"><a class="button" href="${readme}">${this.say('Install and usage', '入れ方と使い方')}</a> <a href="${REPO}">GitHub</a></p>
</section>
<figure><img src="${this.root}demo.gif" alt="${this.say(
      'Saving the text adds a shape to the diagram. Renaming a shape in the diagram updates the text.',
      'テキストを保存すると図に図形が増え、図で名前を変えるとテキストが変わる。',
    )}"><figcaption>${this.say('Recorded in VS Code with the Draw.io Integration extension', 'VS Code と Draw.io Integration 拡張機能の画面を撮ったもの')}</figcaption></figure>
<section class="stats">
${stat('requirements', String(this.specs.length), this.say('specs', '仕様'))}
${stat('tests', `${passed} / ${tests.length}`, this.say('tests passed', 'テスト合格'))}
${stat('tests', `${failed} / ${notRun}`, this.say('failed / not run', '失敗 / 未実行'))}
${stat('coverage', total ? percent(total.lines) : '–', this.say('line coverage of core', 'core の行カバレッジ'))}
</section>
<h2 id="documents">${this.say('Documents', '文書')}</h2>
<ul class="cards">
${card('syntax', 'How to write a .drawml file, with examples.', '.drawml の書き方と例。')}
${card('requirements', 'What drawml must do, and why. Requirements, reasons and specs.', '何を、なぜ満たすか。要求・理由・仕様。')}
${card('architecture', 'Layers, the three-way comparison, and design decisions.', '層の分け方、3 点の比較、設計の判断。')}
${card('tests', 'Test levels, and every test case with its latest result.', 'テストレベルと、全テストケースの最新の結果。')}
${card('traceability', 'Which code implements each spec, and which tests verify it.', '仕様ごとの、実装した場所と確かめたテスト。')}
${card('coverage', 'How much of core the tests run, file by file.', 'テストが core をどれだけ通ったか。ファイルごと。')}
${card('shapes', 'Every shape and icon name you can use.', '使える形とアイコンの名前。')}
${card('glossary', 'Terms used in these documents.', '文書で使う言葉の意味。')}
</ul>`;
  }

  private requirements(): string {
    const groups = this.input.groups.map((g) => {
      const requirements = g.requirements.map((r) => {
        const rows = r.specs.map((s) => {
          const id = `<a class="id" href="traceability.html#trace-${s.id}">${s.id}</a>`;
          return `<tr id="${s.id}">${cells('td', [id, this.text(s.text)])}</tr>`;
        });
        return `<section class="requirement">
<h3 id="${r.id}"><span class="id">${r.id}</span> ${this.text(r.text)}</h3>
<p><b>${this.say('Reason', '理由')}</b> ${this.text(r.reason)}</p>
${table(['ID', this.say('Spec', '仕様')], rows)}
</section>`;
      });
      return `<h2 id="${g.id}">${this.text(g.title)}</h2>\n${requirements.join('\n')}`;
    });
    return `<h1>${this.say('Requirements Specification', '要求仕様書')}</h1>
<p class="lead">${this.say(
      'Written in USDM form: each requirement has a reason and the specs that satisfy it. Select a spec id to see its code and tests.',
      'USDM の形式で、要求ごとに理由と、それを満たす仕様を書いています。仕様の ID を選ぶと、実装とテストに移ります。',
    )}</p>
${groups.join('\n')}`;
  }

  // @trace SPEC-DEV-009
  private syntax(): string {
    // 言語の切り替えは、ページの上にある
    const text = this.input.docs.syntax[this.lang].replace(/^.*\]\(syntax(\.ja)?\.md\).*\n\n/m, '');
    return this.markdown(text, 'docs');
  }
  private architecture(): string {
    return this.markdown(this.input.docs.architecture[this.lang]);
  }
  private glossary(): string {
    return this.markdown(this.input.docs.glossary[this.lang]);
  }

  // @trace SPEC-DEV-006
  private shapes(): string {
    const name = (n: string) => `<code>@${n}</code>`;
    const icons = (service: string) =>
      ICONS.filter((i) => i.name.startsWith(`${service}.`))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((i) => {
          const short = i.aliases.map(name).join(' ');
          return `<tr>${cells('td', [name(i.name), esc(i.title), short])}</tr>`;
        });
    const head = (what: string) => [
      this.say('Name', '名前'),
      what,
      this.say('Also accepted', '略称'),
    ];
    const service = this.say('Service', 'サービス');
    return `<h1>${this.say('Shapes and icons', '形とアイコンの一覧')}</h1>
<p class="lead">${this.say(
      'Names you can write after a label, such as <code>fn [Orders] @aws.lambda</code>. In VS Code, type <code>@</code> to search them.',
      'ラベルの後ろに書ける名前です（例: <code>fn [注文] @aws.lambda</code>）。VS Code では <code>@</code> を打つと探せます。',
    )}</p>
<h2 id="basic">${this.say('Basic shapes', '基本の形')}</h2>
<p>${SHAPES.filter((n) => !DFD.some((d) => d === n))
      .map(name)
      .join(' ')}</p>
<h2 id="dfd">${this.say('Data flow diagrams', 'データフロー図（DFD）')}</h2>
<p>${DFD.map(name).join(' ')}</p>
<h2 id="aws">AWS</h2>
${table(head(service), icons('aws'))}
<h2 id="azure">Azure</h2>
${table(head(service), icons('azure'))}
<h2 id="electrical">${this.say('Electrical symbols', '電気記号')}</h2>
${table(head(this.say('Symbol', '記号')), icons('electrical'))}`;
  }

  private tests(): string {
    const { tests } = this.input;
    const [passedLabel, failedLabel, notRunLabel] = [
      this.say('Passed', '合格'),
      this.say('Failed', '失敗'),
      this.say('Not run', '未実行'),
    ];
    const levels = Object.entries(LEVELS).map(([key, name]) => {
      const found = tests.filter((t) => levelOf(t.id) === key);
      const { passed, failed, notRun } = this.counts(found);
      const values = [`<code>${key}-</code>`, this.text(name), found.length];
      return `<tr>${cells('td', [...values, passed, failed, notRun])}</tr>`;
    });
    const head = ['ID', this.say('Level', 'レベル'), this.say('Cases', '件数')];
    const summary = table(
      [...head, passedLabel, failedLabel, notRunLabel],
      levels,
      ' class="numbers"',
    );
    const cases = Object.entries(LEVELS).map(([key, name]) => {
      const rows = tests
        .filter((t) => levelOf(t.id) === key)
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((t) => {
          const specs = t.specs.map((s) => this.specLink(s)).join(' ');
          const values = [this.source(t, t.id), this.text(t.title), specs, this.result(t.id)];
          return `<tr id="${t.id}">${cells('td', values)}</tr>`;
        });
      const columns = [
        'ID',
        this.say('What it checks', '確かめること'),
        this.say('Specs', '仕様'),
        this.say('Result', '結果'),
      ];
      return `<h3 id="cases-${key}">${this.text(name)}</h3>\n${table(columns, rows)}`;
    });
    return this.markdown(this.input.docs.testDesign[this.lang])
      .replace('<!-- test-summary -->', () => summary)
      .replace('<!-- test-cases -->', () => cases.join('\n'));
  }

  private traceability(): string {
    const { traces, tests, groups } = this.input;
    const modules = [...new Set(traces.map((t) => t.path))];
    const short = (path: string) => (path.split('/').at(-1) ?? path).replace(/\.\w+$/, '');
    const testsOf = (id: string) => tests.filter((t) => t.specs.includes(id));
    const constraint = `<span class="muted">${this.say('Constraint', '制約')}</span>`;

    const columns = [
      this.say('Spec', '仕様'),
      this.say('Implementation', '実装'),
      this.say('Tests', 'テスト'),
    ];
    const detail = groups.map((g) => {
      const rows = g.requirements
        .flatMap((r) => r.specs)
        .map((s) => {
          const places = traces.filter((t) => t.specs.includes(s.id));
          const code = places.map((t) => this.source(t, `${short(t.path)}: ${t.symbol}`));
          const checks = testsOf(s.id).map((t) => `${this.testLink(t.id)} ${this.result(t.id)}`);
          return `<tr id="trace-${s.id}">${cells('td', [
            `${this.specLink(s.id)}<br>${this.text(s.text)}`,
            code.length > 0 ? code.join('<br>') : constraint,
            checks.join('<br>'),
          ])}</tr>`;
        });
      const title = `<h3 id="detail-${g.id}">${this.text(g.title)}</h3>`;
      return `${title}\n${table(columns, rows, ' class="trace"')}`;
    });

    const matrix = this.specs.map((s) => {
      const marks = modules.map((m) =>
        traces.some((t) => t.path === m && t.specs.includes(s.id)) ? '●' : '',
      );
      const levels = Object.keys(LEVELS).map(
        (key) => testsOf(s.id).filter((t) => levelOf(t.id) === key).length || '',
      );
      return `<tr><th scope="row">${this.specLink(s.id)}</th>${cells('td', [...marks, ...levels])}</tr>`;
    });
    const head = [
      this.say('Spec', '仕様'),
      ...modules.map((m) => `<span title="${m}">${short(m)}</span>`),
      ...Object.keys(LEVELS),
    ];

    const needed = this.specs.filter((s) => !s.isConstraint);
    const done = needed.filter((s) => traces.some((t) => t.specs.includes(s.id)));
    const verified = this.specs.filter((s) => testsOf(s.id).length > 0);
    const tagged = tests.filter((t) => t.specs.length > 0);
    const ratio = (label: string, a: unknown[], b: unknown[]) =>
      `<tr>${cells('td', [label, `${a.length} / ${b.length}`])}</tr>`;
    const summary = [
      ratio(this.say('Specs with an implementation', '実装のある仕様'), done, needed),
      ratio(this.say('Specs with a test', 'テストのある仕様'), verified, this.specs),
      ratio(this.say('Tests with a spec', '仕様のあるテスト'), tagged, tests),
    ];

    return `<h1>${this.say('Traceability Matrix', 'トレーサビリティマトリクス')}</h1>
<p class="lead">${this.say(
      'Generated from the <code>@trace</code> and <code>@verifies</code> tags in the source. CI fails if any link is missing.',
      'ソースの <code>@trace</code> と <code>@verifies</code> のタグから作っています。対応が欠けると CI が失敗します。',
    )}</p>
<h2 id="summary">${this.say('Summary', '集計')}</h2>
${table([this.say('Item', '項目'), this.say('Count', '件数')], summary, ' class="numbers"')}
<p>${this.say('Constraints apply to the whole project, so they need only a test.', '制約はプロジェクト全体にかかるため、テストだけを求めます。')}</p>
<h2 id="matrix">${this.say('Specs and modules', '仕様とモジュール')}</h2>
<p>${this.say('● marks the modules that implement a spec. Numbers count the tests at each level.', '● は仕様を実装しているモジュール、数字はレベルごとのテストの件数です。')}</p>
${table(head, matrix, ' class="matrix"')}
<h2 id="details">${this.say('From spec to code and tests', '仕様から実装とテストへ')}</h2>
${detail.join('\n')}`;
  }

  private coverage(): string {
    const bar = (n: number) =>
      `<span class="bar"><i style="width:${n}%"></i></span><span class="value">${percent(n)}</span>`;
    const name = (c: Coverage) =>
      c.path === 'total' ? `<b>${this.say('Total', '合計')}</b>` : `<code>${esc(c.path)}</code>`;
    const rows = this.input.coverage.map(
      (c) => `<tr>${cells('td', [name(c), bar(c.lines), bar(c.branches), bar(c.functions)])}</tr>`,
    );
    const head = [
      this.say('File', 'ファイル'),
      this.say('Lines', '行'),
      this.say('Branches', '分岐'),
      this.say('Functions', '関数'),
    ];
    const report = `<p><a href="${this.root}coverage/index.html">${this.say('Line-by-line report', '行ごとの報告')}</a></p>`;
    const none = `<p>${this.say('Not measured in this build.', 'このサイトを作ったときは測っていません。')}</p>`;
    return `<h1>${this.say('Coverage', 'カバレッジ')}</h1>
<p class="lead">${this.say(
      'Measured on <code>src/core</code> and <code>src/cli</code> with the component, acceptance and static tests. CI requires at least 90% of lines and 80% of branches. <code>src/extension</code> is tested in a real VS Code and is not measured.',
      '<code>src/core</code> と <code>src/cli</code> を、コンポーネント・受け入れ・静的の各テストで測ったもの。CI は行 90%・分岐 80% 以上を求めます。<code>src/extension</code> は本物の VS Code で確かめており、測っていません。',
    )}</p>
${rows.length > 0 ? `${table(head, rows, ' class="coverage-table"')}\n${report}` : none}`;
  }
}

const MERMAID = `<script type="module">
import mermaid from 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';
const dark = matchMedia('(prefers-color-scheme: dark)').matches;
mermaid.initialize({ theme: dark ? 'dark' : 'neutral' });
</script>`;
