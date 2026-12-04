import { setTimeout as delay } from 'node:timers/promises';
/** Never persist provider exception messages: they can contain URLs, prompts or credentials. */
export class ModelTransportError extends Error {
  constructor(readonly code: string, readonly stage: 'request' | 'body', readonly host: string, readonly attempts: number, readonly requestId?: string) {
    super(`Model transport failed (${code}; stage=${stage}; host=${host}; attempts=${attempts}${requestId ? '; requestId=' + requestId : ''}).`);
    this.name = 'ModelTransportError';
  }
}
export function networkCode(error: unknown): string {
  const queue: unknown[] = [error]; let checked = 0;
  while (queue.length && checked++ < 12) {
    const value = queue.shift(); if (!value || typeof value !== 'object') continue;
    const e = value as { code?: unknown; cause?: unknown; errors?: unknown[]; name?: string };
    if (typeof e.code === 'string' && /^[A-Z][A-Z0-9_]{1,80}$/.test(e.code)) return e.code;
    if (e.cause) queue.push(e.cause); if (Array.isArray(e.errors)) queue.push(...e.errors.slice(0, 4));
  }
  return 'MODEL_NETWORK_ERROR';
}
const safeBeforeRequest = new Set(['EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT']);
export async function modelFetch(url: URL, init: RequestInit, transport: typeof fetch, wait: (ms: number, signal: AbortSignal) => Promise<unknown> = (ms, signal) => delay(ms, undefined, { signal })): Promise<Response> {
  const signal = init.signal!;
  for (let attempt = 1; ; attempt++) {
    signal.throwIfAborted();
    try { return await transport(url, init); }
    catch (error) {
      signal.throwIfAborted();
      const code = networkCode(error);
      // Resets and socket failures may happen after request acceptance: never replay those automatically.
      if (attempt < 3 && safeBeforeRequest.has(code)) { await wait(attempt * 500, signal); continue; }
      throw new ModelTransportError(code, 'request', url.hostname, attempt);
    }
  }
}
