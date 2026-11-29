// Run after all platform artifacts have been collected. Never uploads anything.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { validateManifest, stableVersion, REPOSITORY } from '../apps/server/src/update/protocol.mjs';
const root = resolve(import.meta.dirname, '..');
const tag = process.argv[2]; const version = stableVersion(tag);
const revision = execFileSync('git', ['rev-parse', `${tag}^{commit}`], { cwd: root, encoding: 'utf8' }).trim();
if (execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim()) throw new Error('Release checkout must be clean');
if (execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim() !== revision) throw new Error('Build checkout must match release tag');
const dir = resolve(process.argv[3] || join(root, 'release'));
const assets = [];
for (const name of await readdir(dir)) {
  let platform, arch, kind;
  const mac = new RegExp(`^DreamaticArt-${version.replaceAll('.', '\\.')}-(?:mac-)?(arm64|x64)\\.zip$`).exec(name);
  const win = new RegExp(`^DreamaticArt-${version.replaceAll('.', '\\.')}-windows-(x64|arm64)-setup\\.exe$`).exec(name);
  if (mac) { platform = 'darwin'; arch = mac[1]; kind = 'mac-zip'; }
  else if (win) { platform = 'win32'; arch = win[1]; kind = 'nsis'; }
  else continue;
  const bytes = await readFile(join(dir, name));
  assets.push({ name, platform, arch, kind, size: bytes.length, sha512: createHash('sha512').update(bytes).digest('base64'), url: `${REPOSITORY}/releases/download/${encodeURIComponent(tag)}/${name}` });
}
const notes = await readFile(join(dir, 'release-notes.txt'), 'utf8');
const m = validateManifest({ schemaVersion: 1, tag, version, revision, publishedAt: new Date().toISOString(), notes, releaseUrl: `${REPOSITORY}/releases/tag/${encodeURIComponent(tag)}`, compatibility: { dataSchema: 1, migrations: false }, assets });
await writeFile(join(dir, 'dreamatic-update.json'), JSON.stringify(m, null, 2) + '\n');
console.log('Created release/dreamatic-update.json; inspect and upload with all referenced artifacts.');
