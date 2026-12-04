import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { createContract, planningFeasible, planningIssues, initialDesign } from '../dist/native/designer.js';
import { emptyResearch } from '../dist/native/researcher.js';
import { nativeWorkflows } from '../dist/native/workflows.js';
import { assemblePresentation } from '../dist/native/delivery.js';
import { buildPlan } from '../dist/native/builder.js';
import { TaskStore } from '../dist/native/store.js';
import { hash } from '../dist/native/validation.js';
import { SessionRegistry } from '../dist/session-registry.js';
import { createDraftRun } from '../dist/run-store.js';
import { workflowInventory } from '../dist/workflow-store.js';
import { commitNativeDelivery, listSolutionVersions, readSolutionFile } from '../dist/solution-versions.js';

const signal = () => new AbortController().signal;
function fixturePlan() {
  return { schemaVersion: 1, requirementVersion: hash('mine brief'), contractVersion: hash('original contract'), scope: '地下矿车设计', requirements: ['r1'], decisions: [{ id: 'concept', rationale: 'Compare modular alternatives' }], edges: [], nodes: ['document', 'image'].map(kind => ({
    id: kind, kind, requirementIds: ['r1'], decisionIds: ['concept'], required: true, deliverable: true,
    workflowRef: kind, workflowVersion: '1', inputs: [], outputs: [{ name: 'file', type: kind === 'document' ? 'markdown' : 'image' }], parameters: {}, acceptance: [{ id: 'file-valid', mode: 'automatic', parameters: {} }],
    contentSpec: { title: '矿车', content: '# 矿车设计\n模块化平台', alternatives: 'A or B', tradeoffs: 'Weight and payload', risks: 'Network loss', prompt: 'mine vehicle', width: 256, height: 256 },
  })) };
}
const executionHash = plan => hash({ planHash: hash(plan), workflows: plan.nodes.map(n => [n.workflowRef, n.workflowVersion]), imageModel: process.env.DREAMATIC_IMAGE_MODEL ?? '', imageBase: process.env.DREAMATIC_IMAGE_BASE_URL ?? '', imageEndpoint: process.env.DREAMATIC_IMAGE_GENERATION_ENDPOINT ?? '' });
async function build(root, taskId, plan) {
  let imageCalls = 0;
  const bytes = await sharp({ create: { width: 256, height: 256, channels: 3, background: '#777777' } }).png().toBuffer();
  const records = await buildPlan({ plan, executionSpecHash: executionHash(plan), workflows: nativeWorkflows(root, taskId, async () => { imageCalls++; return { bytes }; }), records: {}, concurrency: 2, signal: signal(), save: async () => {} });
  assert.equal(imageCalls, 1);
  return records;
}
test('application contract always requires one showcase without modifying research deliverables', () => {
  const kinds = ['document', 'image', 'document'];
  assert.deepEqual(createContract('brief', kinds).requiredDeliverables, ['document', 'image', 'showcase']);
  assert.deepEqual(kinds, ['document', 'image', 'document']);
  const plan = fixturePlan();
  assert.equal(planningFeasible(plan, ['document', 'image'], ['document', 'image', 'showcase']), false);
  const page = { ...structuredClone(plan.nodes[0]), id: 'showcase', kind: 'showcase', workflowRef: 'showcase', outputs: [{ name: 'file', type: 'html' }], inputs: plan.nodes.map(n => ({ name: n.id, type: n.outputs[0].type })) };
  plan.edges = plan.nodes.map(n => ({ from: n.id, output: 'file', to: 'showcase', input: n.id }));
  plan.nodes.push(page);
  assert.equal(planningFeasible(plan, ['document', 'image', 'showcase'], ['document', 'image', 'showcase']), true);
  plan.nodes.push({ ...page, id: 'another-showcase' });
  assert.equal(planningFeasible(plan, ['document', 'image', 'showcase'], ['document', 'image', 'showcase']), false);
  plan.nodes.pop(); plan.nodes[1].kind = 'video';
  assert.ok(planningIssues(plan, ['document', 'image', 'showcase'], ['document', 'image', 'showcase']).some(issue => /Required artifact image must have kind image/.test(issue)));
});

test('local presentation is deterministic and refuses changed inputs or output on retry', async () => {
  const root = await mkdtemp(join(tmpdir(), 'native-presentation-'));
  try {
    const plan = fixturePlan(), before = structuredClone(plan), records = await build(root, 'task', plan);
    const options = { root, taskId: 'task', title: '<矿车>', plan, records, signal: signal() };
    const first = await assemblePresentation(options);
    assert.deepEqual(await assemblePresentation({ ...options, previous: first }), first);
    assert.deepEqual(plan, before);
    const bytes = await readFile(join(root, first.artifact.path), 'utf8');
    assert.match(bytes, /&lt;矿车&gt;/); assert.match(bytes, /模块化平台/); assert.match(bytes, /<img/);
    await writeFile(join(root, first.artifact.path), bytes.replace('模块化平台', 'changed'));
    await assert.rejects(assemblePresentation({ ...options, previous: first }), /assembly changed/);
    await writeFile(join(root, first.artifact.path), bytes);
    await writeFile(join(root, records.document.outputs.file.path), 'tampered');
    await assert.rejects(assemblePresentation({ ...options, previous: first }), /input changed/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('resume failed delivery reuses built media, preserves frozen DAG, publishes provenance and clears stale error', async () => {
  const root = await mkdtemp(join(tmpdir(), 'native-delivery-resume-'));
  const noModel = async () => { throw new Error('Paid/model call forbidden during resume'); };
  const registry = new SessionRegistry(root, root, undefined, { model: noModel, designModel: noModel });
  try {
    await registry.initialize();
    const session = await registry.create('矿车', 'sample');
    await createDraftRun(root, session.id, '矿车', 'sample');
    await registry.dispose();
    const runRoot = join(root, 'runs/sample'), plan = fixturePlan(), records = await build(runRoot, session.id, plan);
    const store = new TaskStore(join(runRoot, 'native/tasks', session.id));
    const contract = { ...createContract('mine brief', ['document', 'image']), version: plan.contractVersion, requiredDeliverables: ['document', 'image'] };
    const state = { schemaVersion: 1, engine: 'dreamatic-native', taskId: session.id, projectId: 'sample', phase: 'failed', lastSeq: 0, fencingToken: 1, planRevision: 1, plan, planHash: hash(plan), frozenPlanHash: hash(plan), executionSpecHash: executionHash(plan), build: records, reviews: {}, contract, design: { ...initialDesign(), calls: 4, error: 'Error: Invalid delivery manifest' }, research: { ...emptyResearch(), report: 'mine brief', deliverables: ['document', 'image'], requirements: ['mine vehicle'] } };
    await store.initialize(state); await store.commit('seed', 0, 1, s => s);
    await registry.initialize();
    await registry.execute(session.id, 'sample', '继续', () => {});
    const saved = JSON.parse(await readFile(join(runRoot, 'native/tasks', session.id, 'snapshot.json'), 'utf8'));
    assert.equal(saved.phase, 'delivered'); assert.equal(saved.design.error, undefined);
    assert.deepEqual(saved.build, records); assert.deepEqual(saved.plan, plan);
    assert.equal(saved.design.calls, 4); assert.equal(saved.planHash, hash(plan));
    const versions = await listSolutionVersions(root, 'sample'); assert.equal(versions.length, 1);
    const manifest = JSON.parse((await readSolutionFile(root, 'sample', versions[0].id, 'manifest.json')).bytes.toString());
    assert.equal(manifest.presentation.source, 'application-publishing');
    assert.equal(manifest.planHash, hash(plan)); assert.equal(manifest.artifacts.length, 3);
    const events = await workflowInventory(root, 'sample');
    assert.ok(events.some(e => e.label === '交付展示页装配'));
    assert.equal(events.find(e => e.nativeCompletion).nativeCompletion.deliverables.length, 3);
    const bundle = { taskId: session.id, planHash: hash(plan), executionSpecHash: executionHash(plan), title: '矿车', requirementVersion: plan.requirementVersion, research: '', design: '', artifacts: manifest.artifacts };
    await assert.rejects(commitNativeDelivery(root, 'sample', { ...bundle, artifacts: manifest.artifacts.filter(a => a.kind !== 'showcase') }), /exactly one showcase; found 0/);
    await assert.rejects(commitNativeDelivery(root, 'sample', { ...bundle, artifacts: [...manifest.artifacts, { ...manifest.artifacts.at(-1), id: 'extra-page' }] }), /exactly one showcase; found 2/);
    await assert.rejects(commitNativeDelivery(root, 'sample', { ...bundle, artifacts: [...manifest.artifacts, manifest.artifacts[0]] }), /Duplicate delivery artifact ID/);
  } finally { await registry.dispose(); await rm(root, { recursive: true, force: true }); }
});
