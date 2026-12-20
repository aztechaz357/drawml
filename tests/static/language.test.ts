import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { messages, t, useLanguage } from '../../src/core/messages';
import { parse } from '../../src/core/parser';

const JAPANESE = /[\u3040-\u30ff\u4e00-\u9fff「」（）、。]/;
const read = (path: string) => readFileSync(path, 'utf8');
const json = (path: string) => JSON.parse(read(path)) as Record<string, string>;

describe('英語と日本語の表示', () => {
  afterEach(() => useLanguage('ja'));

  // @verifies SPEC-VSC-007
  it('SA-05 すべての文言に英語と日本語があり、言葉が混ざっていない', () => {
    expect(Object.keys(messages.ja).sort()).toEqual(Object.keys(messages.en).sort());
    const say = (m: unknown) => (typeof m === 'function' ? String(m('x', 'x', 'x')) : String(m));
    for (const [key, m] of Object.entries(messages.en)) expect(say(m), key).not.toMatch(JAPANESE);
    for (const [key, m] of Object.entries(messages.ja)) expect(say(m), key).toMatch(JAPANESE);
  });

  // @verifies SPEC-VSC-007
  it('SA-06 日本語の環境だけ日本語にし、ほかは英語にする', () => {
    for (const [locale, expected] of [
      ['ja', messages.ja],
      ['ja-JP', messages.ja],
      ['en', messages.en],
      ['fr', messages.en],
    ] as const) {
      useLanguage(locale);
      expect(t(), locale).toBe(expected);
    }
    expect(parse('a -> b').errors[0]?.message).toBe('"a" is not defined');
  });

  // @verifies SPEC-VSC-007
  it('SA-07 文言の一覧の外に、日本語の文言を書かない', () => {
    const files = readdirSync('src', { recursive: true, encoding: 'utf8' });
    for (const f of files.filter((f) => f.endsWith('.ts') && !f.endsWith('messages.ts'))) {
      const code = read(`src/${f}`).replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
      expect(
        code.split('\n').filter((l) => JAPANESE.test(l)),
        f,
      ).toEqual([]);
    }
    expect(read('package.json')).not.toMatch(JAPANESE);
  });

  // @verifies SPEC-VSC-007
  it('SA-08 package.json の文言が、両方の言語で定義されている', () => {
    const used = [...read('package.json').matchAll(/"%([^%"]+)%"/g)].map((m) => m[1]).sort();
    expect(used.length).toBeGreaterThan(0);
    expect(Object.keys(json('package.nls.json')).sort()).toEqual(used);
    expect(Object.keys(json('package.nls.ja.json')).sort()).toEqual(used);
    expect(read('package.nls.json')).not.toMatch(JAPANESE);
    for (const text of Object.values(json('package.nls.ja.json'))) expect(text).toMatch(JAPANESE);
  });

  // @verifies SPEC-VSC-008
  it('SA-09 英語と日本語の README が互いにリンクし、リンク先のファイルがある', () => {
    const [en, ja] = [read('README.md'), read('README.ja.md')];
    expect(en.replace('日本語', '')).not.toMatch(JAPANESE);
    expect(en).toContain('](README.ja.md)');
    expect(ja).toContain('](README.md)');
    const headings = (s: string) => s.match(/^## /gm)?.length;
    expect(headings(en)).toBe(headings(ja));
    for (const [, path] of `${en}${ja}`.matchAll(/\]\((?!https?:)([^)#]+)\)/g)) {
      expect(existsSync(path as string), path).toBe(true);
    }
  });
});
