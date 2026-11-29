import { randomUUID } from 'node:crypto';
// Only instantiated by the packaged desktop child. No browser HTTP update endpoints.
export function createDesktopUpdateGate({ busy, transport = process, now = Date.now }) {
  let draining = null, sealed = false, inflight = 0;
  const clients = new Map();
  const notify = () => transport.send?.({ type: 'dreamatic-update-gate-state', draining });
  function drain() {
    if (!draining) { draining = randomUUID(); notify(); }
    if (busy() || inflight || !clients.size || [...clients.values()].some(c => c.ack !== draining || c.at < now() - 10000)) return false;
    sealed = true; return true;
  }
  function message(m) {
    if (m?.type === 'dreamatic-update-client') {
      if (!m.client || !/^[a-f0-9-]{36}$/.test(m.client.id)) return;
      // Only the main renderer can use this IPC bridge; replace its pre-reload identity.
      clients.clear();
      clients.set(m.client.id, { at: now(), ack: m.client.ack === draining ? draining : null });
    }
    if (m?.type !== 'dreamatic-update-gate') return;
    let result;
    if (m.action === 'drain') result = drain();
    else if (m.action === 'resume') { draining = null; sealed = false; notify(); result = true; }
    else return;
    transport.send?.({ type: 'dreamatic-update-gate-result', id: m.id, result });
  }
  transport.on('message', message);
  return {
    drain, get draining() { return draining; }, get sealed() { return sealed; },
    track() { inflight++; let done = false; return () => { if (!done) { done = true; inflight--; } }; },
    dispose() { transport.off('message', message); },
  };
}
