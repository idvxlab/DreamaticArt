import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { compareVersions, stableVersion, validateManifest, selectAsset, downloadHost, fetchManifest } from '../../server/src/update/protocol.mjs';
import { UpdateController } from '../../server/src/update/controller.mjs';
const bytes = 'verified source';
function manifest() {
  const tag = 'v2.10.0-release', name = 'DreamaticArt-2.10.0-mac-arm64.zip';
  return { schemaVersion: 1, version: '2.10.0', tag, revision: 'a'.repeat(40), publishedAt: '2026-11-29T00:00:00Z', notes: 'test', releaseUrl: `https://github.com/idvxlab/DreamaticArt/releases/tag/${tag}`, compatibility: { minNode: '22.19.0', dataSchema: 1, migrations: false }, assets: [{ platform: 'darwin', arch: 'arm64', kind: 'mac-zip', name, size: bytes.length, sha512: createHash('sha512').update(bytes).digest('base64'), url: `https://github.com/idvxlab/DreamaticArt/releases/download/${tag}/${name}` }] };
}
async function directory(t) { const dir = await mkdtemp(join(tmpdir(), 'dreamatic-update-test-')); t.after(() => rm(dir, { recursive: true, force: true })); return dir; }
test('stable comparison, legacy tags, architecture and invalid manifests', () => {
  assert.equal(compareVersions('2.9.0', 'v2.10.0-release'), -1);
  assert.equal(compareVersions('2.11.0', '2.10.0'), 1);
  assert.equal(stableVersion('v2.4.1-release-tag'), '2.4.1');
  for (const v of ['2.1.0-beta', 'main', '2.0']) assert.throws(() => stableVersion(v));
  const m = validateManifest(manifest()); assert.equal(selectAsset(m, 'darwin', 'x64'), undefined);
  for (const alter of [m => m.assets[0].sha512 = '', m => m.assets[0].url = 'https://evil.test/x', m => m.assets[0].name = '../bad', m => m.compatibility.migrations = true, m => m.revision = 'main', m => { m.assets[0].kind = 'source'; m.assets[0].platform = 'source'; m.assets[0].arch = 'any'; }]) { const bad = manifest(); alter(bad); assert.throws(() => validateManifest(bad)); }
});
test('expired and unavailable metadata cannot authorize updates', async () => {
  await assert.rejects(fetchManifest(async () => Response.json({ update: manifest(), stale: true })), /stale/);
  await assert.rejects(fetchManifest(async () => new Response('', { status: 503 })), /503/);
});
test('no download without consent, deduplicated checks, ready barrier and persistent success', async t => {
  const dir = await directory(t); let checks = 0, prepared = 0, installed = 0, safe = false;
  const options = { path: join(dir, 'state.json'), current: { version: '2.9.0' }, platform: 'darwin', arch: 'arm64', fetcher: async () => { checks++; await new Promise(r => setTimeout(r, 5)); return Response.json({ update: manifest() }); }, adapter: { prepare: async () => { prepared++; }, drain: async () => safe, install: async () => { installed++; } } };
  const c = new UpdateController(options); await c.initialize();
  await Promise.all([c.check(), c.check()]); assert.equal(checks, 1); assert.equal(prepared, 0);
  assert.equal(c.state.phase, 'available');
  await c.command('install'); const operation = c.operation; await c.command('install'); await operation;
  assert.equal(prepared, 1); assert.equal(installed, 0); assert.equal(c.state.phase, 'ready');
  safe = true; await c.command('restart'); await c.operation; assert.equal(installed, 1);
  const restored = new UpdateController({ ...options, current: { version: '2.10.0' } }); await restored.initialize(); assert.equal(restored.state.phase, 'succeeded');
  assert.equal((await readdir(dir)).length, 1);
});
test('skip, snooze, manual check and no downgrade', async t => {
  const dir = await directory(t); let now = 0;
  const c = new UpdateController({ path: join(dir, 'state.json'), current: { version: '2.9.0' }, platform: 'darwin', arch: 'arm64', adapter: {}, now: () => now, fetcher: async () => Response.json({ update: manifest() }) });
  await c.initialize(); await c.check(); await c.command('skip'); assert.equal(c.snapshot().visible, false);
  await c.check(); assert.equal(c.snapshot().visible, true);
  await c.command('later'); await c.check(false); assert.equal(c.snapshot().visible, false);
  now += 86400001; c.state.skip = null; assert.equal(c.snapshot().visible, true);
  c.current.version = '3.0.0'; await c.check(); assert.equal(c.state.phase, 'current');
});
test('desktop verifies pinned feed before download and propagates signature rejection', async () => {
  const { prepareDesktopUpdate } = await import('../updates.mjs');
  const m = manifest(), asset = m.assets[0]; let downloads = 0;
  const updater = {
    setFeedURL() {}, on() {}, off() {},
    checkForUpdates: async () => ({ updateInfo: { version: m.version, files: [{ url: asset.url, sha512: asset.sha512, size: asset.size }] }, cancellationToken: { cancel() {} } }),
    downloadUpdate: async () => { downloads++; throw new Error('Signature verification failed'); },
  };
  await assert.rejects(prepareDesktopUpdate(updater, m, asset, new AbortController().signal, () => {}, 'https://www.dreamatic.art'), /Signature/);
  assert.equal(downloads, 1);
  updater.checkForUpdates = async () => ({ updateInfo: { version: '9.0.0' } });
  await assert.rejects(prepareDesktopUpdate(updater, m, asset, new AbortController().signal, () => {}, 'https://www.dreamatic.art'), /differs/);
  assert.equal(downloads, 1);
});
