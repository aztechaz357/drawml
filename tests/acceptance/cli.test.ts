import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildCli } from '../../scripts/pack-cli';

let dir = '';
const at = (name: string) => join(dir, name);
const env = () => ({ ...process.env, DRAWML_STATE_DIR: at('state'), LC_ALL: 'en_US.UTF-8' });
const drawml = (...args: string[]) =>
  spawnSync(process.execPath, [at('drawml.js'), ...args], {
    cwd: dir,
    env: env(),
    encoding: 'utf8',
  });

describe('配るコマンド', () => {
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'drawml-cli-'));
    await buildCli(dir);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

  // @verifies SPEC-CLI-001 SPEC-CLI-002 SPEC-CLI-007
  it('AT-04 VS Code なしで、テキスト → 図、図 → テキストができる', () => {
    const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
    expect(drawml('--version').stdout.trim()).toBe(version);
    writeFileSync(at('a.drawml'), 'web [Web]\ndb  [DB]  @cylinder\n\nweb -> db : SQL\n');
    expect(drawml('apply', 'a.drawml')).toMatchObject({ status: 0, stdout: 'Created a.drawio\n' });
    writeFileSync(at('b.drawio'), readFileSync(at('a.drawio')));
    expect(drawml('extract', 'b.drawio')).toMatchObject({
      status: 0,
      stdout: 'Created b.drawml\n',
    });
    expect(readFileSync(at('b.drawml'), 'utf8')).toBe(readFileSync(at('a.drawml'), 'utf8'));
    expect(drawml('apply').status).toBe(2);
  });

  // @verifies SPEC-CLI-005 SPEC-CLI-007
  it('AT-05 watch は、保存すると図を作り、止めるまで動き続ける', async () => {
    const child = spawn(process.execPath, [at('drawml.js'), 'watch'], { cwd: dir, env: env() });
    let output = '';
    child.stdout.on('data', (d) => {
      output += d;
    });
    try {
      await expect.poll(() => output, { timeout: 10000 }).toContain('Watching .');
      writeFileSync(at('w.drawml'), 'x [X]\n');
      await expect.poll(() => output, { timeout: 10000 }).toContain('Created w.drawio');
      expect(child.exitCode).toBeNull();
    } finally {
      const closed = new Promise((r) => child.once('close', r));
      child.kill();
      await closed;
    }
  }, 25000);
});
