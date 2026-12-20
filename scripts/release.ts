// 公開する前に版がそろっているかを確かめ、その版の変更点を出す
//   node scripts/release.ts v1.2.3 > notes.md
import { readFileSync } from 'node:fs';

export interface Versions {
  manifest: string;
  lock: string[];
  changelog: string;
}

export function readVersions(): Versions {
  const read = (path: string) => readFileSync(path, 'utf8');
  const lock = JSON.parse(read('package-lock.json'));
  return {
    manifest: JSON.parse(read('package.json')).version,
    lock: [lock.version, lock.packages[''].version],
    changelog: read('CHANGELOG.md'),
  };
}

/** タグの版の変更点。版がそろっていなければ例外にする。 */
// @trace SPEC-DEV-008
export function releaseNotes(tag: string, { manifest, lock, changelog }: Versions): string {
  if (tag !== `v${manifest}`) {
    throw new Error(`タグ ${tag} が、package.json の版 ${manifest} と違います`);
  }
  if (lock.some((version) => version !== manifest)) {
    throw new Error(`package-lock.json の版 ${lock.join('・')} が、${manifest} と違います`);
  }
  const section = changelog
    .replaceAll('\r\n', '\n')
    .split(/^## /m)
    .find((s) => s.startsWith(`${manifest} `));
  const notes = section?.slice(section.indexOf('\n')).trim();
  if (!notes) throw new Error(`CHANGELOG.md に ${manifest} の変更点がありません`);
  return `${notes}\n`;
}

if (import.meta.main) process.stdout.write(releaseNotes(process.argv[2] ?? '', readVersions()));
