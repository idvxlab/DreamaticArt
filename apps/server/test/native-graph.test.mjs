import test from 'node:test';
import assert from 'node:assert/strict';
import { planningGraph } from '../dist/native/graph-view.js';
test('graph projects current plan with distinct namespaces and build state, without prompts or secrets', () => {
  const state = { projectId: 'p', taskId: 't', phase: 'building', planRevision: 4, planHash: 'hash', frozenPlanHash: 'hash', plan: { decisions: [{ id: 'image', rationale: 'Selected a quiet narrative' }], nodes: [
    { id: 'image', kind: 'image', contentSpec: { title: '主视觉', prompt: 'private-generation-prompt' }, requirementIds: ['r1'], decisionIds: ['image'], deliverable: true },
    { id: 'showcase', kind: 'showcase', contentSpec: { title: '作品展示' }, requirementIds: ['r1'], decisionIds: [], deliverable: true },
  ], edges: [{ from: 'image', output: 'file', to: 'showcase', input: 'hero' }] }, build: { image: { status: 'succeeded', outputs: { file: { path: '/private/file' } } }, showcase: { status: 'running' } }, research: { secret: 'private-research' } };
  const before = structuredClone(state), graph = planningGraph(state);
  assert.equal(graph.revision, 4); assert.equal(graph.frozen, true);
  assert.deepEqual(graph.nodes.map(n => n.id), ['decision:image', 'artifact:image', 'artifact:showcase']);
  assert.deepEqual(graph.nodes.map(n => n.status), ['planned', 'succeeded', 'running']);
  assert.deepEqual(graph.edges.map(e => e.kind), ['reasoning', 'dependency']);
  assert.doesNotMatch(JSON.stringify(graph), /private-generation-prompt|private-research|private\/file/);
  assert.deepEqual(state, before);
});
test('unplanned task has empty graph and no false frozen state', () => {
  assert.deepEqual(planningGraph({ projectId: 'p', taskId: 't', phase: 'planning', planRevision: 0 }), { projectId: 'p', taskId: 't', revision: 0, phase: 'planning', frozen: false, nodes: [], edges: [] });
});
