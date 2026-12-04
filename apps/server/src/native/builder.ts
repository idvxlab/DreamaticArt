import { reportedTokens, mediaSummary, type MediaAttempt } from './media-usage.js';
import type { ArtifactNode, Plan } from './contracts.js';
import { hash, validatePlan } from './validation.js';
export interface Artifact extends PosterReference { path: string; digest: string; type: string }
import type { PosterReference } from './artifact-poster.js';
export interface NodeRecord { status: 'pending' | 'running' | 'succeeded' | 'failed' | 'blocked'; key: string; attempts: number; outputs?: Record<string, Artifact>; mediaAttempts?: MediaAttempt[]; error?: string }
export interface Workflow {
  version: string;
  /** Only registered workflows with durable remote identity can reconcile interrupted attempts. */
  reconcile?: Workflow['execute'];
  execute(node: ArtifactNode, inputs: Record<string, Artifact>, signal: AbortSignal, context?: { recordUsage: (usage: unknown) => Promise<void> }): Promise<Record<string, Artifact>>;
  verify(node: ArtifactNode, outputs: Record<string, Artifact>): Promise<boolean>;
}
/** Deterministic scheduling only. Never calls Designer or changes the frozen plan. */
export async function buildPlan(options: {
  plan: Plan; executionSpecHash: string; workflows: Record<string, Workflow>;
  records: Record<string, NodeRecord>; concurrency: number; maxMediaExecutions?: number; signal: AbortSignal;
  save: (records: Record<string, NodeRecord>) => Promise<void>;
}): Promise<Record<string, NodeRecord>> {
  validatePlan(options.plan);
  if (!Number.isSafeInteger(options.concurrency) || options.concurrency < 1 || options.concurrency > 32) throw new Error('Invalid concurrency');
  const records = structuredClone(options.records), nodes = options.plan.nodes;
  // Serialize all durable state changes, including independent workflow completions.
  let writes: Promise<void> = Promise.resolve();
  const save = () => { const snapshot = structuredClone(records); const next = writes.then(() => options.save(snapshot)); writes = next; return next; };
  for (const node of nodes) {
    const workflow = options.workflows[node.workflowRef];
    if (!workflow || workflow.version !== node.workflowVersion) throw new Error('Unknown workflow version: ' + node.id);
    const previous = records[node.id];
    // A running remote request requires reconciliation, never blind re-submission.
    if (previous?.status === 'running' && !workflow.reconcile) throw new Error('External job reconciliation required: ' + node.id);
    if (!previous) records[node.id] = { status: 'pending', key: '', attempts: 0 };
  }
  const recovering = new Set(nodes.filter(n => ['running', 'failed', 'blocked'].includes(records[n.id]!.status) && options.workflows[n.workflowRef]!.reconcile).map(n => n.id));
  for (const id of recovering) records[id]!.status = 'pending';
  for (const record of Object.values(records)) if (record.status === 'blocked') record.status = 'pending';
  const mediaIds = nodes.filter(n => n.kind === 'image' || n.kind === 'video').map(n => n.id);
  const mediaLimit = options.maxMediaExecutions ?? mediaIds.length;
  if (!Number.isSafeInteger(mediaLimit) || mediaLimit < 0) throw new Error('Invalid media execution budget');
  const active = new Map<string, Promise<void>>();
  let schedulerFailure: unknown;
  const start = (node: ArtifactNode) => {
    const run = (async () => {
      const inputs: Record<string, Artifact> = {};
      for (const edge of options.plan.edges.filter(e => e.to === node.id)) {
        const output = records[edge.from]?.outputs?.[edge.output];
        if (!output) throw new Error('Missing upstream output'); inputs[edge.input] = output;
      }
      const key = hash({ executionSpecHash: options.executionSpecHash, node, inputs });
      const record = records[node.id]!, workflow = options.workflows[node.workflowRef]!;
      if (record.status === 'succeeded') {
        if (record.key !== key || !record.outputs || !await workflow.verify(node, record.outputs)) throw new Error('Cached output changed: ' + node.id);
        return;
      }
      if (recovering.has(node.id) && record.key && record.key !== key) throw new Error('Reconciliation specification changed: ' + node.id);
      let attempt: MediaAttempt | undefined;
      if (node.kind === 'image' || node.kind === 'video') {
        const usage = mediaSummary(records, mediaIds);
        if (!recovering.has(node.id) && usage.executions + usage.legacyAttempts >= mediaLimit) { record.status = 'blocked'; record.error = 'Media execution budget exhausted'; await save(); return; }
        attempt = { id: key + ':' + (record.attempts + 1), kind: node.kind, operation: recovering.has(node.id) ? 'reconcile' : 'execute', status: 'reserved', tokens: null };
        (record.mediaAttempts ??= []).push(attempt);
      }
      const recordUsage = async (raw: unknown) => {
        if (!attempt) throw new Error('Usage outside a media attempt');
        const tokens = reportedTokens(raw);
        if (attempt.status === 'reported') { if (attempt.tokens !== tokens) throw new Error('Conflicting media usage receipt'); return; }
        attempt.tokens = tokens; attempt.status = tokens === null ? 'unknown' : 'reported'; await save();
      };
      record.status = 'running'; record.key = key; record.attempts++; delete record.error;
      await save();
      try {
        options.signal.throwIfAborted();
        const outputs = await (recovering.has(node.id) ? workflow.reconcile! : workflow.execute)(node, inputs, options.signal, { recordUsage });
        options.signal.throwIfAborted();
        if (node.outputs.some(p => !outputs[p.name] || outputs[p.name]!.type !== p.type || !outputs[p.name]!.digest || !outputs[p.name]!.path) || !await workflow.verify(node, outputs)) throw new Error('Artifact acceptance failed');
        record.outputs = outputs; record.status = 'succeeded';
      } catch (error) {
        record.status = 'failed'; record.error = error instanceof Error ? error.message : String(error);
      }
      if (attempt?.status === 'reserved') attempt.status = 'unknown';
      await save();
    })().catch(error => { schedulerFailure ??= error; }).finally(() => { active.delete(node.id); });
    active.set(node.id, run);
  };
  // Verify successful outputs before allowing consumers to run.
  for (const node of nodes) if (records[node.id]!.status === 'succeeded') {
    start(node); await Promise.all(active.values()); if (schedulerFailure) throw schedulerFailure;
  }
  while (true) {
    if (!options.signal.aborted && !schedulerFailure) for (const node of nodes) {
      if (active.size >= options.concurrency) break;
      if (records[node.id]!.status !== 'pending') continue;
      const parents = options.plan.edges.filter(e => e.to === node.id).map(e => records[e.from]!);
      if (parents.some(p => p.status === 'failed' || p.status === 'blocked')) { records[node.id]!.status = 'blocked'; await save(); }
      else if (parents.every(p => p.status === 'succeeded')) start(node);
    }
    if (!active.size) break;
    await Promise.race(active.values());
  }
  await writes;
  if (schedulerFailure) throw schedulerFailure;
  options.signal.throwIfAborted();
  return records;
}
