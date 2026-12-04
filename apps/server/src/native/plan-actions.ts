import type { Plan, Review, TaskSnapshot, Contract } from './contracts.js';
import { assertReady, hash, validatePlan } from './validation.js';
export function replacePlan(state: TaskSnapshot, plan: Plan, baseRevision: number): TaskSnapshot {
  if (state.phase !== 'planning' || state.planRevision !== baseRevision) throw new Error('Plan revision conflict');
  validatePlan(plan);
  const planHash = hash(plan);
  if (planHash === state.planHash) return state;
  const next = { ...state, plan: structuredClone(plan), planHash, planRevision: baseRevision + 1, reviews: {} };
  delete next.frozenPlanHash;
  return next;
}
export function recordReview(state: TaskSnapshot, review: Review): TaskSnapshot {
  if (state.phase !== 'planning' || !state.planHash || review.planHash !== state.planHash || !['breadth', 'depth', 'detail'].includes(review.dimension)) throw new Error('Review does not match active plan');
  if (!state.plan || !Array.isArray(review.items) || review.items.length > 200) throw new Error('Invalid review items');
  for (const item of review.items) {
    if (![0, 0.5, 1].includes(item.score) || typeof item.evidence !== 'string' || item.evidence.length > 12000) throw new Error('Invalid review evidence');
    // Markdown names artifact nodes explicitly; accept that alias and typography,
    // but never resolve names approximately or silently accept unknown objects.
    const references = [...item.evidence.matchAll(/(?:^|[^a-zA-Z0-9_-])(node|artifact|decision|plan)\s*[:：]\s*`?([a-zA-Z0-9_-]+)/g)];
    const available = [...state.plan.nodes.map(n => 'node:' + n.id), ...state.plan.decisions.map(d => 'decision:' + d.id), 'plan:scope', 'plan:requirements', 'plan:nodes', 'plan:decisions', 'plan:dependencies'];
    if (!references.length) throw new Error(`Review check ${item.id}: no evidence reference found. Use an actual reference: ${available.join(', ')}. Markdown spaces and artifact: aliases are accepted.`);
    const unknown = references.filter(([, kind, id]) => kind === 'plan' ? !['scope', 'requirements', 'nodes', 'decisions', 'dependencies'].includes(id!) : kind === 'decision' ? !state.plan!.decisions.some(d => d.id === id) : !state.plan!.nodes.some(n => n.id === id));
    if (unknown.length) throw new Error(`Review check ${item.id}: unknown evidence ${unknown.map(([, kind, id]) => kind + ':' + id).join(', ')}. Available references: ${available.join(', ')}.`);
  }
  const checks = state.contract?.checks[review.dimension];
  if (checks && (review.items.length !== checks.length || new Set(review.items.map(item => item.id)).size !== checks.length || review.items.some(item => !checks.some(check => check.id === item.id)))) throw new Error(`Review ${review.dimension} must include exactly these check IDs: ${checks.map(check => check.id).join(', ')}`);
  return { ...state, reviews: { ...state.reviews, [review.dimension]: structuredClone(review) } };
}
export function finalizePlan(state: TaskSnapshot, contract: Contract, capabilityCheck: (plan: Plan) => boolean): TaskSnapshot {
  if (state.phase !== 'planning' || !state.plan) throw new Error('No plan to freeze');
  assertReady(state.plan, contract, state.reviews, capabilityCheck);
  return { ...state, phase: 'plan_ready', frozenPlanHash: state.planHash! };
}
export function allowedActions(state: TaskSnapshot): string[] {
  switch (state.phase) {
    case 'needs_input': return ['answer', 'cancel'];
    case 'needs_review': return ['accept', 'reject', 'cancel'];
    case 'interrupted': return ['resume', 'cancel'];
    case 'budget_exhausted': return ['increase_budget', 'cancel'];
    case 'no_progress': return ['revise_strategy', 'cancel'];
    case 'blocked': return ['resolve_blocker', 'cancel'];
    case 'failed': return ['inspect_failure', 'cancel'];
    case 'delivered': return ['new_task', 'edit'];
    case 'cancelled': return ['new_task'];
    default: return ['interrupt'];
  }
}
