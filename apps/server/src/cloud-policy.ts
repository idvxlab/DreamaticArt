import { AsyncLocalStorage } from 'node:async_hooks';
import { CloudError, CloudStore, type CloudUser } from './cloud-store.js';
import { createHash } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
export interface CloudContext {
    store: CloudStore;
    user: CloudUser;
    key: string;
    parentOperation?: string;
    uncertain?: boolean;
}
export const cloudContext = new AsyncLocalStorage<CloudContext>();
export const tenantDirectory = (root: string, id: string) => join(root, 'users', createHash('sha256').update(id).digest('hex'));
export async function safeCloudPath(root: string, path: string) {
    const logicalBase = resolve(root), base = await realpath(root), requested = resolve(path);
    const candidate = requested === logicalBase ? base : requested.startsWith(logicalBase + sep) ? resolve(base, requested.slice(logicalBase.length + 1)) : requested;
    if (candidate !== base && !candidate.startsWith(base + sep))
        throw new CloudError(404, 'NOT_FOUND');
    let current = base;
    for (const part of candidate.slice(base.length).split(sep).filter(Boolean)) {
        current = join(current, part);
        const info = await lstat(current).catch(e => { if (e.code === 'ENOENT')
            return undefined; throw e; });
        if (!info)
            break;
        if (info.isSymbolicLink())
            throw new CloudError(404, 'NOT_FOUND');
    }
    return candidate;
}
export function beginGeneration(kind: string, project: string, resource: string, input: unknown, continuation = false) {
    const ctx = cloudContext.getStore();
    if (!ctx || ctx.parentOperation)
        return undefined;
    return { ...ctx.store.reserve(ctx.user.id, kind, project, resource, input, ctx.key, continuation), store: ctx.store };
}
export function settleGeneration(ticket: ReturnType<typeof beginGeneration>, state: 'succeeded' | 'failed' | 'waiting' | 'review') {
    if (ticket && !ticket.replay)
        ticket.store.settle(ticket.operation.id, state!=='succeeded' && uncertainGeneration() ? 'review' : state);
}

/** Remote acceptance may have happened: retain the reservation until reconciled. */
export function markGenerationUncertain() { const ctx=cloudContext.getStore(); if(ctx)ctx.uncertain=true; }
export function uncertainGeneration() { return Boolean(cloudContext.getStore()?.uncertain); }
export function failedGenerationState(error:unknown):'failed'|'review' {
  return uncertainGeneration() || /timeout|timed out|submission result is unknown|remote task is retained/i.test(error instanceof Error?error.message:String(error)) ? 'review' : 'failed';
}
