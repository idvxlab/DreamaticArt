import test from 'node:test';
import assert from 'node:assert/strict';
import { reportedTokens, mediaSummary } from '../dist/native/media-usage.js';
import { buildPlan } from '../dist/native/builder.js';
const node = id => ({ id, kind: 'image', requirementIds: ['r'], decisionIds: [], deliverable: true, required: true, workflowRef: 'image', workflowVersion: '1', contentSpec: { title: 'Image', prompt: 'Study' }, parameters: {}, inputs: [], outputs: [{ name: 'file', type: 'image' }], acceptance: [{ id: 'file-valid', mode: 'automatic', parameters: {} }] });
const plan = ids => ({ schemaVersion: 1, requirementVersion: 'r', contractVersion: 'c', scope: 'Images', requirements: ['r'], decisions: [], nodes: ids.map(node), edges: [] });
const output = { file: { path: 'image.png', digest: 'hash', type: 'image' } };
test('usage accepts actual zero, excludes invalid numbers and never double-counts detail tokens', () => {
  assert.equal(reportedTokens({ total_tokens: 40, input_tokens: 10, output_tokens: 30, output_tokens_details: { reasoning_tokens: 5 } }), 40);
  assert.equal(reportedTokens({ input_tokens: 10, output_tokens: 30 }), 40);
  for (const value of [undefined, {}, { total_tokens: -1 }, { total_tokens: '100' }, { total_tokens: NaN }, { input_tokens: 1 }, { total_tokens: 1.5 }]) assert.equal(reportedTokens(value), null);
  assert.equal(reportedTokens({ total_tokens: 0 }), 0);
});
test('durable reservation precedes side effects; repeated receipt is idempotent even when download fails', async () => {
  const snapshots = [];
  const records = await buildPlan({ plan: plan(['one']), executionSpecHash: 's', records: {}, concurrency: 1, signal: new AbortController().signal, save: async s => snapshots.push(structuredClone(s)), workflows: { image: { version: '1', verify: async () => true, execute: async (_node, _inputs, _signal, context) => {
    assert.equal(snapshots.at(-1).one.mediaAttempts[0].status, 'reserved');
    await context.recordUsage({ total_tokens: 42 }); await context.recordUsage({ total_tokens: 42 }); throw new Error('download failed');
  } } } });
  assert.equal(records.one.status, 'failed');
  const summary = mediaSummary(records, ['one']); assert.equal(summary.executions, 1); assert.equal(summary.reportedTokens, 42); assert.equal(summary.unreportedAttempts, 0);
});
test('concurrent media reserves cannot overrun execution limit and cached success is free', async () => {
  let calls = 0;
  const args = { plan: plan(['one','two']), executionSpecHash: 's', records: {}, concurrency: 2, maxMediaExecutions: 1, signal: new AbortController().signal, save: async () => {}, workflows: { image: { version: '1', verify: async () => true, execute: async () => { calls++; return output; } } } };
  const records = await buildPlan(args); assert.equal(calls, 1); assert.equal(records.two.status, 'blocked'); assert.match(records.two.error, /budget/);
  await buildPlan({ ...args, records }); assert.equal(calls, 1);
  assert.equal(mediaSummary(records, ['one','two']).unreportedAttempts, 1);
});
test('reconciliation is distinct from a generation reservation and cannot refund unknown old usage', async () => {
  const args = { plan: plan(['one']), executionSpecHash: 's', records: {}, concurrency: 1, signal: new AbortController().signal, save: async () => {}, workflows: { image: { version: '1', verify: async () => true, execute: async () => output } } };
  const records = await buildPlan(args); records.one.status = 'running';
  const restored = await buildPlan({ ...args, records, maxMediaExecutions: 1, workflows: { image: { ...args.workflows.image, execute: async () => { throw new Error('fresh call forbidden'); }, reconcile: async () => output } } });
  const summary = mediaSummary(restored, ['one']); assert.equal(summary.executions, 1); assert.equal(summary.reconciliations, 1); assert.equal(summary.reportedTokens, null);
  assert.equal(mediaSummary({ old: { attempts: 3 } }, ['old']).legacyAttempts, 3);
});

test('image service callback records receipt before a subsequent download error', async () => {
  const { nativeWorkflows } = await import('../dist/native/workflows.js');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const root = await mkdtemp(join(tmpdir(), 'native-usage-callback-'));
  try {
    const workflows = nativeWorkflows(root, 'task', async options => {
      assert.equal(typeof options.onUsage, 'function');
      await options.onUsage({ total_tokens: 80 });
      throw new Error('provider accepted, download failed');
    });
    const p = plan(['one']); Object.assign(p.nodes[0].contentSpec, { width: 256, height: 256 });
    const records = await buildPlan({ plan: p, executionSpecHash: 's', records: {}, concurrency: 1, signal: new AbortController().signal, save: async () => {}, workflows });
    assert.equal(records.one.status, 'failed'); assert.equal(mediaSummary(records, ['one']).reportedTokens, 80);
  } finally { await rm(root, { recursive: true, force: true }); }
});
