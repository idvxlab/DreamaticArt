import { readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname } from 'node:path';
import { compareVersions, fetchManifest, selectAsset, INTERVAL } from './protocol.mjs';
export async function atomicJSON(path, value) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = path + '.' + randomUUID() + '.tmp';
  await writeFile(temporary, JSON.stringify(value), { mode: 0o600 });
  await rename(temporary, path);
}
export class UpdateController {
  constructor({ path, current, platform, arch, adapter, fetcher, now = Date.now }) {
    Object.assign(this, { path, current, platform, arch, adapter, fetcher, now });
    this.state = { phase: 'idle', current, autoCheck: true, lastCheck: null, error: null, capability: adapter.reason ?? null };
  }
  async initialize() {
    const saved = await readFile(this.path, 'utf8').then(JSON.parse).catch(() => ({}));
    for (const k of ['autoCheck', 'skip', 'snooze', 'lastCheck', 'target', 'phase', 'error']) if (saved[k] !== undefined) this.state[k] = saved[k];
    if (['downloading', 'preparing', 'ready', 'installing'].includes(this.state.phase)) {
      this.manual = true;
      this.state.phase = this.state.target === this.current.version ? 'succeeded' : 'error';
      if (this.state.phase === 'error') this.state.error = 'Update interrupted; check and retry';
    } else if (!['error', 'succeeded'].includes(this.state.phase)) this.state.phase = 'idle';
    await this.save();
  }
  snapshot() {
    return { ...this.state, visible: !!this.manual || !!this.state.release && ['available', 'unavailable', 'error'].includes(this.state.phase) && this.state.skip !== this.state.release.version && !(this.state.snooze > this.now()) };
  }
  async save() { const value = JSON.parse(JSON.stringify(this.state)); this.saving = (this.saving ?? Promise.resolve()).catch(() => {}).then(() => atomicJSON(this.path, value)); await this.saving; }
  start() {
    this.initial = setTimeout(() => { if (this.state.autoCheck) void this.check(false); }, 15000); this.initial.unref?.();
    this.timer = setInterval(() => { if (this.state.autoCheck) void this.check(false); }, INTERVAL); this.timer.unref?.();
  }
  dispose() { clearTimeout(this.initial); clearInterval(this.timer); this.abort?.abort(); }
  async check(manual = true) {
    if (this.operation) return this.operation;
    if (['ready', 'installing'].includes(this.state.phase)) return this.snapshot();
    this.operation = (async () => {
      this.manual = manual; this.state.phase = 'checking'; this.state.error = null;
      try {
        const m = await fetchManifest(this.fetcher); this.manifest = m;
        this.state.lastCheck = this.now();
        this.state.release = { version: m.version, notes: m.notes, releaseUrl: m.releaseUrl };
        this.asset = selectAsset(m, this.platform, this.arch);
        this.state.phase = compareVersions(m.version, this.current.version) > 0 ? this.asset && !this.adapter.reason ? 'available' : 'unavailable' : 'current';
      } catch (e) { this.state.phase = 'error'; this.state.error = e.message; }
      await this.save(); return this.snapshot();
    })().finally(() => { this.operation = null; });
    return this.operation;
  }
  async command(action, value) {
    if (action === 'check') return this.check();
    if (action === 'cancel') { if (this.state.phase === 'installing') throw new Error('Installation cannot be cancelled'); this.abort?.abort(); await this.adapter.cancel?.(); if (this.state.phase === 'ready') { await this.adapter.resume?.(); this.state.phase = 'available'; await this.save(); } return this.snapshot(); }
    if (action === 'install') {
      if (this.operation) return this.snapshot();
      if (this.state.phase !== 'available' || !this.manifest || !this.asset || this.adapter.reason) throw new Error('No installable update');
      this.abort = new AbortController(); this.state.target = this.manifest.version;
      this.operation = this.run().finally(() => { this.operation = null; });
      return this.snapshot();
    }
    if (action === 'restart') { if (this.state.phase !== 'ready') throw new Error('Update is not ready'); this.operation ??= this.finish().finally(() => { this.operation = null; }); return this.snapshot(); }
    if (action === 'dismiss') { this.manual = false; if (this.state.phase === 'succeeded') this.state.phase = 'idle'; await this.save(); return this.snapshot(); }
    if (action === 'auto' && typeof value === 'boolean') this.state.autoCheck = value;
    else if (action === 'skip') this.state.skip = this.state.release?.version;
    else if (action === 'later') this.state.snooze = this.now() + 86400000;
    else throw new Error('Unknown update action');
    this.manual = false; await this.save(); return this.snapshot();
  }
  async run() {
    try {
      this.state.phase = 'downloading'; await this.save();
      await this.adapter.prepare(this.manifest, this.asset, this.abort.signal, p => { Object.assign(this.state, p); });
      this.state.phase = 'ready'; await this.save();
      await this.finish();
    } catch (e) {
      this.state.phase = 'error'; this.state.error = e.message; await this.adapter.resume?.(); await this.save();
    }
  }
  async finish() {
    try {
      if (!await this.adapter.drain()) { this.state.phase = 'ready'; await this.save(); return; }
      if (this.abort?.signal.aborted) throw new Error('Update cancelled');
      this.state.phase = 'installing'; await this.save();
      await this.adapter.install();
    } catch (e) { this.state.phase = 'error'; this.state.error = e.message; await this.adapter.resume?.(); await this.save(); }
  }
}
