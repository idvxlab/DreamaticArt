import { open, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
/** Exclusive local-process ownership. This is not a distributed lease. */
export async function lockWorkspace(root: string): Promise<() => Promise<void>> {
  const path = join(root, 'native-harness.lock'), token = randomUUID();
  const acquire = async () => { const file = await open(path, 'wx'); try { await file.writeFile(JSON.stringify({ pid: process.pid, token })); await file.sync(); } finally { await file.close(); } };
  try { await acquire(); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    const recoveryPath = path + '.recovery';
    const recovery = await open(recoveryPath, 'wx');
    try {
    // A malformed or live owner's lock is never stolen. Dead local owners can be recovered.
    const owner = JSON.parse(await readFile(path, 'utf8'));
    if (!Number.isSafeInteger(owner.pid) || owner.pid < 1 || typeof owner.token !== 'string') throw new Error('Invalid native workspace lock; inspect before recovery');
    try { process.kill(owner.pid, 0); throw new Error('Native workspace already has a live writer'); }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw e; }
    const latest = JSON.parse(await readFile(path, 'utf8'));
    if (latest.token !== owner.token) throw new Error('Native workspace lock changed');
    await rm(path); await acquire();
    } finally { await recovery.close(); await rm(recoveryPath); }
  }
  return async () => { const owner = await readFile(path, 'utf8').then(JSON.parse); if (owner.token !== token) throw new Error('Native workspace ownership lost'); await rm(path); };
}
