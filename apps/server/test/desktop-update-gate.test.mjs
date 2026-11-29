import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createDesktopUpdateGate } from '../src/update/desktop-gate.mjs';
test('desktop gate waits for tasks, writes and saved page acknowledgements, and resumes editing', () => {
 const transport = new EventEmitter(); transport.send = () => {};
 let busy = true;
 const gate = createDesktopUpdateGate({ busy: () => busy, transport });
 assert.equal(gate.drain(), false); busy = false; assert.equal(gate.drain(), false);
 const id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
 transport.emit('message', { type: 'dreamatic-update-client', client: { id, ack: null } }); assert.equal(gate.drain(), false);
 transport.emit('message', { type: 'dreamatic-update-client', client: { id, ack: gate.draining } });
 const finish = gate.track(); assert.equal(gate.drain(), false); finish(); finish();
 assert.equal(gate.drain(), true); assert.equal(gate.sealed, true);
 transport.emit('message', { type: 'dreamatic-update-gate', id: 'test', action: 'resume' }); assert.equal(gate.draining, null); assert.equal(gate.sealed, false);
 gate.dispose(); assert.equal(transport.listenerCount('message'), 0);
});

test('source Web server exposes no update API and writes no updater state', { timeout: 15000 }, async t => {
 const { fork } = await import('node:child_process');
 const { mkdtemp, writeFile, rm, stat } = await import('node:fs/promises');
 const { tmpdir } = await import('node:os');
 const { join } = await import('node:path');
 const home = await mkdtemp(join(tmpdir(), 'dreamatic-web-no-updater-'));
 await writeFile(join(home, '.env'), '');
 const child = fork(new URL('../dist/index.js', import.meta.url), [], { env: { ...process.env, PORT: '0', DREAMATIC_DESKTOP: '0', DREAMATIC_CONFIG_DIR: home, DREAMATIC_WORKSPACE: join(home, 'workspace') }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
 t.after(async () => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); await rm(home, { recursive: true, force: true }); });
 const port = await new Promise((resolve, reject) => {
  let output = ''; child.stdout.on('data', chunk => { output += chunk; const m = /DreamaticArt server: http:\/\/localhost:(\d+)/.exec(output); if (m) resolve(Number(m[1])); });
  child.once('error', reject); child.once('exit', code => reject(new Error(`Server exited ${code}`)));
 });
 for (const [path, method] of [['/api/update', 'GET'], ['/api/update', 'POST'], ['/api/update/client', 'POST']]) {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, { method }); assert.equal(response.status, 404);
 }
 await assert.rejects(stat(join(home, '.dreamatic-update-state.json')), { code: 'ENOENT' });
 const exited = new Promise(resolve => child.once('exit', code => resolve(code))); child.kill('SIGTERM'); assert.equal(await exited, 0);
});
