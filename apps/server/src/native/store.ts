import { observeTiming } from './timing.js';
import { mkdir, open, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Commit, TaskSnapshot } from './contracts.js';
import { hash } from './validation.js';
/** Single-process writer. One instance per task; callers must not share a workspace across processes. */
export class TaskStore {
  private tail: Promise<unknown> = Promise.resolve();
  private state?: TaskSnapshot;
  private digest = '';
  private commands = new Set<string>();
  constructor(readonly directory: string) {}
  async initialize(initial: TaskSnapshot): Promise<TaskSnapshot> {
    await mkdir(this.directory, { recursive: true });
    let bytes = await readFile(join(this.directory, 'events.jsonl'), 'utf8').catch(e => { if (e.code === 'ENOENT') return ''; throw e; });
    if (bytes && !bytes.endsWith('\n')) {
      const boundary = bytes.lastIndexOf('\n') + 1;
      await writeFile(join(this.directory, 'incomplete-' + randomUUID() + '.jsonl'), bytes.slice(boundary));
      const file = await open(join(this.directory, 'events.jsonl'), 'r+');
      try { await file.truncate(Buffer.byteLength(bytes.slice(0, boundary))); await file.sync(); } finally { await file.close(); }
      bytes = bytes.slice(0, boundary);
    }
    this.state = structuredClone(initial);
    for (const line of bytes.split('\n').filter(Boolean)) {
      const commit = JSON.parse(line) as Commit;
      if (commit.schemaVersion !== 1 || commit.seq !== this.state.lastSeq + 1 || commit.state.lastSeq !== commit.seq || commit.previousHash !== this.digest || commit.stateHash !== hash(commit.state) || commit.state.taskId !== initial.taskId || commit.state.projectId !== initial.projectId || commit.fencingToken !== commit.state.fencingToken || commit.fencingToken < this.state.fencingToken || this.commands.has(commit.commandId)) throw new Error('Corrupt task journal');
      this.state = commit.state; this.digest = commit.stateHash; this.commands.add(commit.commandId);
    }
    return this.view();
  }
  view(): TaskSnapshot { if (!this.state) throw new Error('Store not initialized'); return structuredClone(this.state); }
  commit(commandId: string, expectedSeq: number, fencingToken: number, update: (state: TaskSnapshot) => TaskSnapshot): Promise<TaskSnapshot> {
    const work = this.tail.then(async () => {
      if (!commandId) throw new Error('Missing command ID');
      if (this.commands.has(commandId)) return this.view();
      const current = this.view();
      if (current.lastSeq !== expectedSeq || current.fencingToken !== fencingToken) throw new Error('Stale command or execution');
      const state = update(structuredClone(current));
      if (state.taskId !== current.taskId || state.projectId !== current.projectId || state.fencingToken < fencingToken) throw new Error('Invalid identity change');
      observeTiming(state.timing);
      state.lastSeq = expectedSeq + 1;
      const record: Commit = { schemaVersion: 1, commandId, seq: state.lastSeq, fencingToken: state.fencingToken, previousHash: this.digest, stateHash: hash(state), state };
      const file = await open(join(this.directory, 'events.jsonl'), 'a');
      try { await file.writeFile(JSON.stringify(record) + '\n'); await file.sync(); } finally { await file.close(); }
      this.state = state; this.digest = record.stateHash; this.commands.add(commandId);
      // Snapshot is a cache: a failed cache write must not roll back an already durable command.
      const temp = join(this.directory, 'snapshot-' + randomUUID() + '.tmp');
      try { await writeFile(temp, JSON.stringify(state)); await rename(temp, join(this.directory, 'snapshot.json')); } catch { /* journal is authoritative */ }
      return this.view();
    });
    this.tail = work.catch(() => {}); return work;
  }
}
