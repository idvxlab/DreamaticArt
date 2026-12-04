import { performance } from 'node:perf_hooks';
export interface RunTiming {
  segments: Array<{ id: string; observedMs: number }>;
  activeId?: string;
  incomplete: boolean;
}
const clocks = new Map<string, number>();
export function beginTiming(previous: RunTiming | undefined, id: string, incomplete = false, now = performance.now()): RunTiming {
  if (previous?.activeId) throw new Error('An execution interval is already active');
  const timing = structuredClone(previous ?? { segments: [], incomplete });
  if (timing.segments.some(s => s.id === id)) throw new Error('Duplicate execution interval');
  timing.segments.push({ id, observedMs: 0 }); timing.activeId = id; clocks.set(id, now);
  return timing;
}
export function observeTiming(timing: RunTiming | undefined, now = performance.now()): void {
  if (!timing?.activeId) return;
  const start = clocks.get(timing.activeId), segment = timing.segments.find(s => s.id === timing.activeId);
  if (start === undefined || !segment) return;
  segment.observedMs = Math.max(segment.observedMs, now - start, 0);
}
export function closeTiming(timing: RunTiming | undefined, interrupted = false, now = performance.now()): void {
  if (!timing?.activeId) return;
  if (interrupted) timing.incomplete = true; else observeTiming(timing, now);
  clocks.delete(timing.activeId); delete timing.activeId;
}
export function observedDuration(timing: RunTiming | undefined): number | null {
  if (!timing) return null;
  if (new Set(timing.segments.map(s => s.id)).size !== timing.segments.length || timing.segments.some(s => !Number.isFinite(s.observedMs) || s.observedMs < 0)) throw new Error('Invalid execution timing');
  return Math.round(timing.segments.reduce((sum, segment) => sum + segment.observedMs, 0));
}
