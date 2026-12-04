import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, appendFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TaskStore } from '../dist/native/store.js';
import { hash, validatePlan } from '../dist/native/validation.js';
import { replacePlan, recordReview, finalizePlan, allowedActions } from '../dist/native/plan-actions.js';
const initial = () => ({ schemaVersion: 1, engine: 'dreamatic-native', taskId: 'task', projectId: 'project', lastSeq: 0, fencingToken: 1, phase: 'planning', planRevision: 0, reviews: {} });
const plan = () => ({ schemaVersion: 1, requirementVersion: 'r1', contractVersion: 'c1', scope: 'Design a public exhibition', requirements: ['brief'], decisions: [{ id: 'concept', rationale: 'Readable narrative' }], nodes: [{ id: 'report', kind: 'document', requirementIds: ['brief'], decisionIds: ['concept'], deliverable: true, required: true, workflowRef: 'document', workflowVersion: '1', contentSpec: { title: 'Concept' }, parameters: {}, inputs: [], outputs: [{ name: 'file', type: 'markdown' }], acceptance: [{ id: 'exists', mode: 'automatic', parameters: {} }] }], edges: [] });
const dimensions = ['breadth', 'depth', 'detail'];
const contract = () => ({ version: 'c1', requirementVersion: 'r1', requiredDeliverables: ['report'], checks: Object.fromEntries(dimensions.map(d => [d, [{ id: 'check', weight: 1, minimum: 1 }]])), thresholds: { breadth: 1, depth: 1, detail: 1 } });
test('durable journal serializes conflicts, deduplicates commands and recovers incomplete tail', async () => {
  const root = await mkdtemp(join(tmpdir(), 'native-store-'));
  try {
    const store = new TaskStore(root); await store.initialize(initial());
    const results = await Promise.allSettled([
      store.commit('one', 0, 1, s => ({ ...s, phase: 'needs_input' })),
      store.commit('two', 0, 1, s => ({ ...s, phase: 'cancelled' })),
    ]);
    assert.equal(results[0].status, 'fulfilled'); assert.equal(results[1].status, 'rejected');
    await store.commit('one', 0, 1, () => { throw new Error('must not run twice'); });
    await assert.rejects(store.commit('stale-owner', 1, 0, s => s), /Stale/);
    await appendFile(join(root, 'events.jsonl'), '{"partial":');
    const recovered = new TaskStore(root); const state = await recovered.initialize(initial());
    assert.equal(state.phase, 'needs_input'); assert.equal(state.lastSeq, 1);
    await recovered.commit('takeover', 1, 1, s => ({ ...s, fencingToken: 2 }));
    await assert.rejects(recovered.commit('old-owner', 2, 1, s => s), /Stale/);
    const again = new TaskStore(root); assert.equal((await again.initialize(initial())).fencingToken, 2);
    const lines = (await readFile(join(root, 'events.jsonl'), 'utf8')).trim().split('\n');
    const corrupt = JSON.parse(lines[0]); corrupt.state.phase = 'delivered';
    await appendFile(join(root, 'events.jsonl'), JSON.stringify(corrupt) + '\n');
    await assert.rejects(new TaskStore(root).initialize(initial()), /Corrupt/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
test('reviews do not mutate plan revision; all dimensions and capability gate are mandatory', () => {
  let state = replacePlan(initial(), plan(), 0);
  for (const dimension of dimensions.slice(0, 2)) state = recordReview(state, { planHash: state.planHash, dimension, items: [{ id: 'check', score: 1, evidence: 'node:report' }] });
  assert.equal(state.planRevision, 1);
  assert.throws(() => finalizePlan(state, contract(), () => true), /review/);
  state = recordReview(state, { planHash: state.planHash, dimension: 'detail', items: [{ id: 'check', score: 0.5, evidence: 'node:report' }] });
  assert.throws(() => finalizePlan(state, contract(), () => true), /Unsatisfied/);
  state = recordReview(state, { planHash: state.planHash, dimension: 'detail', items: [{ id: 'check', score: 1, evidence: 'node:report' }] });
  assert.throws(() => finalizePlan(state, contract(), () => false), /Capabilities/);
  assert.equal(finalizePlan(state, contract(), () => true).phase, 'plan_ready');
  const updated = plan(); updated.scope = 'Changed scope';
  const changed = replacePlan(state, updated, 1); assert.deepEqual(changed.reviews, {});
  assert.throws(() => recordReview(changed, { planHash: state.planHash, dimension: 'detail', items: [] }), /match/);
});
test('cycles, dangling references and incompatible ports fail before construction', () => {
  const p = plan(); p.nodes[0].inputs.push({ name: 'source', type: 'markdown' });
  assert.throws(() => validatePlan(p), /Unbound/);
  p.edges.push({ from: 'report', output: 'file', to: 'report', input: 'source' });
  assert.throws(() => validatePlan(p), /Cyclic/);
  p.nodes[0].inputs[0].type = 'image'; assert.throws(() => validatePlan(p), /incompatible/);
  const q = plan(); q.nodes[0].requirementIds = ['invented']; assert.throws(() => validatePlan(q), /Unknown/);
  assert.equal(hash({ a: 1, b: 2 }), hash({ b: 2, a: 1 }));
  assert.deepEqual(allowedActions({ ...initial(), phase: 'cancelled' }), ['new_task']);
});

test('builder respects dependency order, bounds concurrency and reuses verified outputs', async () => {
  const { buildPlan } = await import('../dist/native/builder.js');
  const p = plan();
  const second = structuredClone(p.nodes[0]); second.id = 'second';
  const page = structuredClone(second); page.id = 'page'; page.inputs = [{ name: 'source', type: 'markdown' }];
  p.nodes.push(second, page); p.edges.push({ from: 'report', output: 'file', to: 'page', input: 'source' });
  let active = 0, peak = 0, calls = 0; const completed = new Set();
  const workflows = { document: { version: '1', async execute(node, inputs) {
    calls++; active++; peak = Math.max(peak, active);
    if (node.id === 'page') assert.ok(completed.has('report'));
    await new Promise(resolve => setTimeout(resolve, 5)); active--; completed.add(node.id);
    return { file: { path: node.id + '.md', digest: hash(node), type: 'markdown' } };
  }, async verify() { return true; } } };
  const args = { plan: p, executionSpecHash: 'spec', workflows, records: {}, concurrency: 2, signal: new AbortController().signal, save: async () => {} };
  const records = await buildPlan(args); assert.equal(peak, 2); assert.equal(calls, 3);
  assert.ok(Object.values(records).every(r => r.status === 'succeeded'));
  await buildPlan({ ...args, records }); assert.equal(calls, 3);
  await assert.rejects(buildPlan({ ...args, records, executionSpecHash: 'changed' }), /Cached output/);
  const pendingRemote = structuredClone(records); pendingRemote.report.status = 'running';
  await assert.rejects(buildPlan({ ...args, records: pendingRemote }), /reconciliation/);
});

test('model client validates both protocol bodies, truncation and bounded responses', async () => {
  const { requestModel } = await import('../dist/native/model-client.js');
  const config = { protocol: 'openai-completions', baseUrl: 'https://model.invalid/v1', apiKey: 'test-secret', model: 'test', maxOutputTokens: 100, timeoutMs: 1000 };
  let body;
  const fake = async (url, init) => { body = JSON.parse(init.body); assert.equal(url.pathname, '/v1/chat/completions'); return Response.json({ choices: [{ finish_reason: 'stop', message: { content: '{"ok":true}' } }], usage: { prompt_tokens: 10 } }); };
  const result = await requestModel(config, [{ role: 'user', content: 'brief' }], new AbortController().signal, fake);
  assert.equal(result.text, '{"ok":true}'); assert.equal(body.max_tokens, 100);
  const responseConfig = { ...config, protocol: 'openai-responses' };
  const reply = await requestModel(responseConfig, [], new AbortController().signal, async (url, init) => { assert.equal(url.pathname, '/v1/responses'); assert.equal(JSON.parse(init.body).max_output_tokens, 100); return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: 'done' }] }] }); });
  assert.equal(reply.text, 'done'); assert.equal(reply.usage, undefined);
  await assert.rejects(requestModel(config, [], new AbortController().signal, async () => Response.json({ choices: [{ finish_reason: 'length' }] })), /Incomplete/);
  await assert.rejects(requestModel(config, [], new AbortController().signal, async () => new Response('x'.repeat(4_000_001))), /too large/);
});

test('Markdown evidence aliases and spacing resolve exact IDs; unknown objects remain invalid', () => {
  const state = replacePlan(initial(), plan(), 0);
  const review = evidence => ({ planHash: state.planHash, dimension: 'depth', items: [{ id: 'check', score: 0.5, evidence }] });
  for (const evidence of ['artifact: report', 'node : `report`', '`decision: concept`', 'artifact：report', 'plan:nodes lacks enough detail']) {
    assert.ok(recordReview(state, review(evidence)).reviews.depth);
  }
  assert.throws(() => recordReview(state, review('node:unknown')), /unknown evidence node:unknown.*node:report/);
  assert.throws(() => recordReview(state, review('node:report; decision:unknown')), /unknown evidence decision:unknown/);
  assert.throws(() => recordReview(state, review('Missing explanation without a reference')), /no evidence reference found.*node:report/);
  assert.throws(() => recordReview(state, review('decision:report')), /unknown evidence decision:report/);
});
