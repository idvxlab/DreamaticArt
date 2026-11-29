import { useEffect, useState } from 'react';
export interface UpdateState {
  phase: string; current: { version: string; mode: string };
  release?: { version: string; notes: string; releaseUrl: string }; visible?: boolean;
  autoCheck?: boolean; lastCheck?: number; capability?: string; error?: string;
  received?: number; total?: number; draining?: string | null;
}
type Desktop = { update: (action: string, value?: unknown) => Promise<UpdateState> };
const desktop = () => (window as Window & { dreamaticDesktop?: Desktop }).dreamaticDesktop;
export const isDesktopUpdate = () => typeof desktop()?.update === 'function';
const flushers = new Set<() => Promise<void>>();
export function registerUpdateFlush(flush: () => Promise<void>) { flushers.add(flush); return () => { flushers.delete(flush); }; }
let state: UpdateState | undefined, running = false, started = false;
const listeners = new Set<() => void>();
let clientId: string;
export async function updateCommand(action: string, value?: unknown) {
  if (!isDesktopUpdate()) throw new Error('Desktop updates only');
  state = await desktop()!.update(action, value);
  listeners.forEach(fn => fn());
}
async function poll() {
  if (running || !isDesktopUpdate()) return; running = true;
  try {
    state = await desktop()!.update('state'); listeners.forEach(fn => fn());
    let ack: string | null = null;
    if (state.draining) {
      document.querySelector('.app-shell')?.setAttribute('inert', '');
      try {
        await Promise.all([...flushers].map(fn => fn()));
        const drafts = [...document.querySelectorAll<HTMLTextAreaElement>('textarea')].some(el => !el.readOnly && el.value.trim());
        if (!drafts) ack = state.draining;
      } catch { /* A failed save or unsaved settings must block restart. */ }
    } else document.querySelector('.app-shell')?.removeAttribute('inert');
    clientId ??= crypto.randomUUID();
    await desktop()!.update('client', { id: clientId, ack });
  } catch { /* The desktop service may be restarting. */ }
  finally { running = false; }
}
export function useUpdates() {
  const [value, setValue] = useState(state);
  useEffect(() => {
    if (!isDesktopUpdate()) return;
    const notify = () => setValue(state); listeners.add(notify);
    if (!started) { started = true; void poll(); window.setInterval(() => void poll(), 1500); }
    return () => { listeners.delete(notify); };
  }, []);
  return isDesktopUpdate() ? value : undefined;
}
