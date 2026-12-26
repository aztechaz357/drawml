// drawml コマンドの入口。scripts/pack-cli.ts が、package.json と並べて 1 つのファイルにまとめる
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useLanguage } from '../core/messages';
import { run } from './run';

const { env } = process;
const locale = env.LC_ALL || env.LC_MESSAGES || env.LANG;
useLanguage(locale || Intl.DateTimeFormat().resolvedOptions().locale);

const { version } = JSON.parse(readFileSync(join(__dirname, 'package.json'), 'utf8'));
void run(process.argv.slice(2), {
  out: (line) => console.log(line),
  error: (line) => console.error(line),
  version,
  stopped: new Promise((done) => {
    process.once('SIGINT', done);
    process.once('SIGTERM', done);
  }),
}).then((code) => {
  process.exitCode = code;
});
