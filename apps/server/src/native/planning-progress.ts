import type { TaskSnapshot } from './contracts.js';
export function planningGaps(state: TaskSnapshot): string[] {
  if (!state.plan) return ['尚无设计规划，需要覆盖用户需求并建立交付依赖。'];
  const result: string[] = [];
  for (const dimension of ['breadth', 'depth', 'detail'] as const) {
    const review = state.reviews[dimension];
    if (!review) { result.push(`${dimension}：当前规划尚未评估。`); continue; }
    for (const check of state.contract?.checks[dimension] ?? []) {
      const item = review.items.find(i => i.id === check.id);
      if (!item || item.score < check.minimum) result.push(`${dimension}/${check.id}：${item?.evidence ?? '缺少评价证据'}；需要达到 ${check.minimum}。`);
    }
  }
  return result;
}
export interface PlanningStatus { id: string; at: string; label: string; detail: string; state: 'running' | 'completed' | 'error' }
export function planningStatus(state: TaskSnapshot, label: string, detail: string, status: PlanningStatus['state'] = 'completed'): void {
  const design = state.design!;
  design.events ??= [];
  design.events.push({ id: `${state.taskId}-planning-${design.events.length + 1}`, at: new Date().toISOString(), label, detail: detail.slice(0, 1800), state: status });
}

export function finishPlanningWait(state: TaskSnapshot, failed = false): void {
  const event = state.design?.events?.at(-1);
  if (event?.state === 'running') event.state = failed ? 'error' : 'completed';
  if (state.design) delete state.design.waitingSince;
}
