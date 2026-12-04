import { createHash } from 'node:crypto';
import type { Contract, Dimension, Plan, Review } from './contracts.js';
export function canonical(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical((value as Record<string, unknown>)[k])).join(',') + '}';
  throw new Error('Non-JSON state');
}
export const hash = (value: unknown): string => createHash('sha256').update(canonical(value)).digest('hex');
export function validatePlan(plan: Plan): void {
  if (plan.schemaVersion !== 1 || !plan.scope?.trim() || !plan.requirementVersion || !plan.contractVersion) throw new Error('Invalid plan header');
  const unique = (values: string[]) => { if (values.some(v => !/^[\w-]{1,120}$/.test(v)) || new Set(values).size !== values.length) throw new Error('Invalid or duplicate ID'); };
  unique(plan.requirements); unique(plan.decisions.map(d => d.id)); unique(plan.nodes.map(n => n.id));
  const nodes = new Map(plan.nodes.map(n => [n.id, n]));
  for (const node of plan.nodes) {
    if (!['document', 'image', 'video', 'showcase'].includes(node.kind) || !node.workflowRef || !node.workflowVersion || !Object.keys(node.contentSpec).length || !node.acceptance.length) throw new Error('Incomplete artifact specification');
    if (node.requirementIds.some(id => !plan.requirements.includes(id)) || node.decisionIds.some(id => !plan.decisions.some(d => d.id === id))) throw new Error('Unknown requirement or decision');
    unique(node.inputs.map(p => p.name)); unique(node.outputs.map(p => p.name));
    if ([...node.inputs, ...node.outputs].some(p => !p.type)) throw new Error('Missing port type');
  }
  const incoming = new Map(plan.nodes.map(n => [n.id, 0]));
  const bound = new Set<string>();
  for (const edge of plan.edges) {
    const from = nodes.get(edge.from), to = nodes.get(edge.to);
    const output = from?.outputs.find(p => p.name === edge.output), input = to?.inputs.find(p => p.name === edge.input);
    if (!output || !input || input.type !== output.type) throw new Error('Unknown or incompatible port');
    const key = edge.to + ':' + edge.input;
    if (bound.has(key)) throw new Error('Multiple producers for input');
    bound.add(key); incoming.set(edge.to, incoming.get(edge.to)! + 1);
  }
  for (const node of plan.nodes) for (const port of node.inputs) if (!bound.has(node.id + ':' + port.name)) throw new Error('Unbound input');
  const queue = [...incoming].filter(([, n]) => n === 0).map(([id]) => id);
  let count = 0;
  while (queue.length) {
    const id = queue.shift()!; count++;
    for (const e of plan.edges.filter(e => e.from === id)) { const n = incoming.get(e.to)! - 1; incoming.set(e.to, n); if (!n) queue.push(e.to); }
  }
  if (count !== nodes.size) throw new Error('Cyclic execution graph');
}
export function assertReady(plan: Plan, contract: Contract, reviews: Partial<Record<Dimension, Review>>, capabilityCheck: (plan: Plan) => boolean): void {
  validatePlan(plan);
  if (plan.contractVersion !== contract.version || plan.requirementVersion !== contract.requirementVersion) throw new Error('Stale contract');
  if (!contract.requiredDeliverables.length || contract.requiredDeliverables.some(id => !plan.nodes.some(n => n.id === id && n.deliverable && n.required))) throw new Error('Missing required deliverable');
  for (const dimension of ['breadth', 'depth', 'detail'] as const) {
    const review = reviews[dimension], checks = contract.checks[dimension], threshold = contract.thresholds[dimension];
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1 || !checks.length || new Set(checks.map(c => c.id)).size !== checks.length) throw new Error('Invalid evaluation contract');
    if (!review || review.dimension !== dimension || review.planHash !== hash(plan) || review.items.length !== checks.length || new Set(review.items.map(i => i.id)).size !== checks.length) throw new Error('Missing or stale review');
    let score = 0, weight = 0;
    for (const check of checks) {
      const item = review.items.find(i => i.id === check.id);
      if (!(check.weight > 0) || !Number.isFinite(check.weight) || !Number.isFinite(check.minimum) || check.minimum < 0 || check.minimum > 1) throw new Error('Invalid check');
      if (!item || ![0, 0.5, 1].includes(item.score) || !item.evidence.trim() || item.score < check.minimum) throw new Error('Unsatisfied check');
      score += check.weight * item.score; weight += check.weight;
    }
    if (score / weight < threshold) throw new Error('Dimension below threshold');
  }
  if (!capabilityCheck(plan)) throw new Error('Capabilities or budget unavailable');
}
