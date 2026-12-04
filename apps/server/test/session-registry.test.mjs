import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SessionRegistry } from '../dist/session-registry.js';

test('native registry ignores old Pi sessions without changing legacy files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'native-registry-'));
  const registry = new SessionRegistry(root, root);
  try {
    await mkdir(join(root, 'sessions'), { recursive: true });
    const path = join(root, 'sessions/registry.json');
    const legacy = JSON.stringify([{ id: 'legacy', title: 'Old project', messages: [] }]);
    await writeFile(path, legacy);
    await registry.initialize(); assert.deepEqual(await registry.list(), []);
    const session = await registry.create('Native', 'new-project');
    assert.equal(registry.view(session.id).title, 'Native');
    assert.throws(() => registry.view('legacy'), /Unknown session/);
    assert.equal(await readFile(path, 'utf8'), legacy);
    const saved = JSON.parse(await readFile(join(root, 'native-sessions.json'), 'utf8'));
    assert.equal(saved.engine, 'dreamatic-native'); assert.equal(saved.sessions.length, 1);
  } finally { await registry.dispose(); await rm(root, { recursive: true, force: true }); }
});

test('missing and corrupt projects are isolated at startup without resurrecting deleted directories', async () => {
  const { createDraftRun } = await import('../dist/run-store.js');
  const root = await mkdtemp(join(tmpdir(), 'native-recovery-'));
  const first = new SessionRegistry(root, root);
  try {
    await first.initialize();
    const missing = await first.create('Missing', 'missing');
    const broken = await first.create('Broken', 'broken');
    const healthy = await first.create('Healthy', 'healthy');
    await createDraftRun(root, healthy.id, 'Healthy', 'healthy');
    await mkdir(join(root, 'runs/broken'), { recursive: true }); await writeFile(join(root, 'runs/broken/brief.json'), 'not json');
    await first.dispose();
    const restored = new SessionRegistry(root, root);
    try {
      await restored.initialize(); assert.deepEqual((await restored.list()).map(s => s.id), [healthy.id]);
      assert.throws(() => restored.view(missing.id), /unavailable project/);
      assert.throws(() => restored.view(broken.id), /unavailable project/);
      await assert.rejects(readFile(join(root, 'runs/missing/brief.json')), { code: 'ENOENT' });
      const { stat } = await import('node:fs/promises'); await assert.rejects(stat(join(root, 'runs/missing')), { code: 'ENOENT' });
      const saved = JSON.parse(await readFile(join(root, 'native-sessions.json'), 'utf8'));
      assert.equal(saved.sessions.length, 3); assert.ok(saved.sessions.find(s => s.id === missing.id).recoveryError);
      assert.equal(await readFile(join(root, 'runs/broken/brief.json'), 'utf8'), 'not json');
    } finally { await restored.dispose(); }
  } finally { await first.dispose(); await rm(root, { recursive: true, force: true }); }
});

test('project deletion unregisters sessions durably and blocks native execution during deletion', async () => {
  const { createDraftRun, deleteRun } = await import('../dist/run-store.js');
  const root = await mkdtemp(join(tmpdir(), 'native-delete-'));
  const registry = new SessionRegistry(root, root);
  try {
    await registry.initialize(); const session = await registry.create('Delete', 'project');
    await createDraftRun(root, session.id, 'Delete', 'project');
    let release; const gate = new Promise(resolve => { release = resolve; }); let entered; const ready = new Promise(resolve => { entered = resolve; });
    const deletion = registry.removeProject('project', async () => { entered(); await gate; return deleteRun(root, 'project'); });
    await ready;
    await assert.rejects(registry.execute(session.id, 'project', 'brief', () => {}), /deletion in progress/);
    release(); const receipt = await deletion;
    assert.match(receipt.trashedPath, /^\.trash/); assert.deepEqual(await registry.list(), []);
    const saved = JSON.parse(await readFile(join(root, 'native-sessions.json'), 'utf8'));
    assert.equal(saved.sessions[0].recoveryError, 'PROJECT_DELETED');
    await registry.dispose(); const restored = new SessionRegistry(root, root);
    try { await restored.initialize(); assert.deepEqual(await restored.list(), []); }
    finally { await restored.dispose(); }
  } finally { await registry.dispose(); await rm(root, { recursive: true, force: true }); }
});
