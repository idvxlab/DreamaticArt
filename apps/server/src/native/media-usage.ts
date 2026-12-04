export interface MediaAttempt {
  id: string; kind: 'image' | 'video'; operation: 'execute' | 'reconcile';
  status: 'reserved' | 'reported' | 'unknown'; tokens: number | null;
}
/** Provider totals already include cache/reasoning details. Never add those fields again. */
export function reportedTokens(raw: unknown): number | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  const valid = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;
  if ('total_tokens' in value) return valid(value.total_tokens) ? value.total_tokens : null;
  for (const [input, output] of [['input_tokens', 'output_tokens'], ['prompt_tokens', 'completion_tokens']] as const) {
    if (valid(value[input]) && valid(value[output])) { const sum = Number(value[input]) + Number(value[output]); return Number.isSafeInteger(sum) ? sum : null; }
  }
  return null;
}
export function mediaSummary(records: Record<string, { mediaAttempts?: MediaAttempt[]; attempts: number }>, mediaIds: string[]) {
  const entries = mediaIds.flatMap(id => records[id]?.mediaAttempts ?? []);
  const known = entries.filter(e => e.tokens !== null);
  return { executions: entries.filter(e => e.operation === 'execute').length, reconciliations: entries.filter(e => e.operation === 'reconcile').length, reportedTokens: known.length ? known.reduce((sum, entry) => sum + entry.tokens!, 0) : null, unreportedAttempts: entries.filter(e => e.tokens === null).length, legacyAttempts: mediaIds.reduce((sum, id) => sum + Math.max(0, (records[id]?.attempts ?? 0) - (records[id]?.mediaAttempts?.length ?? 0)), 0) };
}
