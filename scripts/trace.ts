// 仕様（spec/usdm）・実装の @trace・テストの @verifies を集める
import { readdirSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';

export type Lang = 'en' | 'ja';
export type Text = Record<Lang, string>;

export interface Spec {
  id: string;
  text: Text;
  /** 制約は、実装の場所を 1 つに決められないので、テストだけを求める。 */
  isConstraint: boolean;
}
export interface Requirement {
  id: string;
  text: Text;
  reason: Text;
  since: string;
  specs: Spec[];
}
export interface Group {
  id: string;
  title: Text;
  requirements: Requirement[];
}
export interface Place {
  path: string;
  line: number;
}
export interface Trace extends Place {
  symbol: string;
  specs: string[];
}
export interface TestCase extends Place {
  id: string;
  title: Text;
  specs: string[];
}

type Raw = Record<string, string> & { requirements: Raw[]; specs: Raw[] };

const SPEC = /SPEC-[A-Z]+-\d{3}/g;
const TEST = /'((?:UT|SIT|AT|SA)(?:-[A-Z]+)?-\d+) ([^']*)'/;
const both = (raw: Raw, key: string): Text => ({
  en: raw[`${key}_en`] ?? '',
  ja: raw[key] ?? '',
});

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => ext.test(f))
    .map((f) => `${dir}/${f.replaceAll('\\', '/')}`)
    .sort();
}

export function readGroups(): Group[] {
  return files('spec/usdm', /\.yaml$/).map((path) => {
    const raw = parse(readFileSync(path, 'utf8')) as Raw;
    return {
      id: raw.group as string,
      title: both(raw, 'title'),
      requirements: raw.requirements.map((r) => ({
        id: r.id as string,
        text: both(r, 'text'),
        reason: both(r, 'reason'),
        since: r.since as string,
        specs: r.specs.map((s) => ({
          id: s.id as string,
          text: both(s, 'text'),
          isConstraint: s.kind === 'constraint',
        })),
      })),
    };
  });
}

/** 実装のタグ。すぐ下の宣言に結び付ける。ワークフローではファイル全体とみなす。 */
export function readTraces(): Trace[] {
  const paths = [...files('src', /\.ts$/), ...files('scripts', /\.(ts|mjs)$/)];
  return [...paths, ...files('.github/workflows', /\.yml$/)].flatMap((path) => {
    const lines = readFileSync(path, 'utf8').split('\n');
    return lines.flatMap((text, i) => {
      if (!/^\s*(\/\/|#) @trace /.test(text)) return [];
      const code = lines.slice(i + 1).find((l) => !/^\s*(\/\/|\/?\*)/.test(l)) ?? '';
      const word = /(?:function|class|const)\s+(\w+)|(\w+)\(/.exec(code);
      const isCode = /\.(ts|mjs)$/.test(path);
      const symbol = isCode ? (word?.[1] ?? word?.[2] ?? '') : (path.split('/').at(-1) ?? '');
      return [{ path, line: i + 2, symbol, specs: text.match(SPEC) ?? [] }];
    });
  });
}

/** テスト。前のテストとの間にある @verifies を、そのテストのものとする。 */
export function readTests(): TestCase[] {
  const titles = parse(readFileSync('tests/titles.yaml', 'utf8')) as Record<
    string,
    string | Partial<Text>
  >;
  return files('tests', /\.(test\.ts|cjs)$/).flatMap((path) => {
    let specs: string[] = [];
    return readFileSync(path, 'utf8')
      .split('\n')
      .flatMap((text, i) => {
        if (/^\s*\/\/ @verifies SPEC/.test(text)) specs.push(...(text.match(SPEC) ?? []));
        const found = TEST.exec(text);
        if (!found) return [];
        const [, id, ja] = found as unknown as [string, string, string];
        const entry = titles[id];
        const title =
          typeof entry === 'object'
            ? { en: entry.en ?? '', ja: entry.ja ?? ja }
            : { en: entry ?? '', ja };
        const test = { id, title, specs, path, line: i + 1 };
        specs = [];
        return [test];
      });
  });
}
