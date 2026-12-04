import { actionMarkdown } from '../dist/native/markdown.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { runDesigner, createContract, planningFeasible } from '../dist/native/designer.js';
import { emptyResearch } from '../dist/native/researcher.js';
const baseline = () => ({ schemaVersion: 1, engine: 'dreamatic-native', taskId: 't', projectId: 'p', lastSeq: 0, fencingToken: 1, phase: 'blocked', planRevision: 0, reviews: {}, research: { ...emptyResearch(), report: 'Confirmed exhibition brief', requirements: ['public exhibition'], deliverables: ['document', 'showcase'] } });
test('invalid specifications are rejected before review with precise feedback; research cannot omit the publishing page', async () => {
  const state = baseline(); state.research.deliverables = ['document'];
  let calls = 0;
  const final = await runDesigner({ state, supportedKinds: ['document', 'showcase'], signal: new AbortController().signal, save: async () => {}, model: async messages => {
    calls++;
    const reply = fakeDesigner(messages);
    if (calls === 1) return { text: reply.text.replace('Crowded entrance', '') };
    if (calls === 2) {
      assert.match(messages[1].content, /document risks is required/);
      assert.match(messages[1].content, /Revision: 0/);
      assert.match(messages[1].content, /Available artifact kinds: document, showcase/);
    }
    return reply;
  } });
  assert.equal(final.phase, 'plan_ready'); assert.equal(final.design.calls, 7);
  assert.deepEqual(final.contract.requiredDeliverables, ['document', 'showcase']);
  assert.deepEqual(final.research.deliverables, ['document']);
});
function plan(context) {
  const node = id => ({ id, kind: id, requirementIds: ['r1'], decisionIds: ['concept'], deliverable: true, required: true, workflowRef: id, workflowVersion: '1', contentSpec: { title: 'Exhibition', content: 'Complete exhibition proposal', alternatives: 'Linear or radial narrative', tradeoffs: 'Clear entry versus open exploration', risks: 'Crowded entrance' }, parameters: {}, inputs: [], outputs: [{ name: 'file', type: id === 'document' ? 'markdown' : 'html' }], acceptance: [{ id: 'file-valid', mode: 'automatic', parameters: {} }] });
  const document = node('document'), showcase = node('showcase');
  showcase.inputs.push({ name: 'description', type: 'markdown' });
  return { schemaVersion: 1, requirementVersion: context.contract.requirementVersion, contractVersion: context.contract.version, scope: 'Public exhibition', requirements: ['r1'], decisions: [{ id: 'concept', rationale: 'Compare approaches and select readable narrative' }], nodes: [document, showcase], edges: [{ from: 'document', output: 'file', to: 'showcase', input: 'description' }] };
}
export function fakeDesigner(messages) {
  const text = messages.at(-1).content;
  const contract = createContract('', ['document', 'showcase']);
  contract.version = /Contract version: (\w+)/.exec(text)[1]; contract.requirementVersion = /Requirement version: (\w+)/.exec(text)[1];
  const reviewed = /Reviewed: ([^\n]*)/.exec(text)[1].split(',');
  const context = { contract, planRevision: Number(/Revision: (\d+)/.exec(text)[1]), planHash: /Plan hash: (\w+)/.exec(text)[1], reviews: Object.fromEntries(reviewed.filter(Boolean).map(k => [k, true])) };
  context.plan = context.planRevision > 0;
  if (!context.plan) return { text: actionMarkdown({ action: 'replace_plan', baseRevision: context.planRevision, prediction: 'Cover confirmed requirement with concrete documents', plan: plan(context) }) };
  for (const dimension of ['breadth', 'depth', 'detail']) if (!context.reviews[dimension]) return { text: actionMarkdown({ action: 'record_review', review: { planHash: context.planHash, dimension, items: context.contract.checks[dimension].map(check => ({ id: check.id, score: 1, evidence: 'node:document; decision:concept' })) } }) };
  if (text.includes('Reflection required: yes')) return { text: '# reflect_prediction\n## difference\nExpected coverage is supported by current reviews.\n## lesson\nKeep explicit dependencies and concrete specifications.' };
  return { text: actionMarkdown({ action: 'finalize_plan' }) };
}
test('native designer freezes only after three actual current-hash evaluations and preserves contract', async () => {
  const snapshots = [];
  const final = await runDesigner({ state: baseline(), supportedKinds: ['document', 'showcase'], signal: new AbortController().signal, save: async s => snapshots.push(structuredClone(s)), model: async messages => fakeDesigner(messages) });
  assert.equal(final.phase, 'plan_ready'); assert.equal(final.planRevision, 1); assert.equal(final.design.calls, 6);
  assert.deepEqual(final.contract, createContract('Confirmed exhibition brief', ['document', 'showcase']));
  assert.equal(Object.keys(final.reviews).length, 3);
  assert.ok(snapshots.some(s => s.phase === 'planning' && Object.keys(s.reviews).length === 1));
  assert.equal(final.research.report, baseline().research.report);
  assert.ok(final.design.predictions[0].difference); assert.ok(final.design.predictions[0].lesson);
  assert.ok(snapshots.some(s => s.design.waitingSince && s.design.events.at(-1).state === 'running'));
  assert.equal(final.design.waitingSince, undefined);
  assert.ok(final.design.events.some(e => e.label === '预测误差与经验'));
  assert.ok(final.design.events.some(e => e.label === '规划已冻结'));
  assert.ok(!final.design.events.some(e => e.state === 'running'));
});
test('missing required capability blocks before paid model request', async () => {
  const state = baseline(); state.research.deliverables.push('video'); let called = false;
  const final = await runDesigner({ state, supportedKinds: ['document', 'showcase'], signal: new AbortController().signal, save: async () => {}, model: async () => { called = true; throw new Error('must not call'); } });
  assert.equal(final.phase, 'blocked'); assert.equal(called, false); assert.match(final.design.error, /video/);
});
test('bad finalization and capability mismatches cannot pass; call budget persists', async () => {
  const state = baseline(); state.design = { calls: 0, maxCalls: 2, stagnant: 0, feedback: '', predictions: [], skills: [], usage: [] };
  const final = await runDesigner({ state, supportedKinds: ['document', 'showcase'], signal: new AbortController().signal, save: async () => {}, model: async () => ({ text: '# finalize_plan' }) });
  assert.equal(final.phase, 'budget_exhausted'); assert.match(final.design.feedback, /No plan/); assert.equal(final.design.calls, 2);
  const context = { contract: createContract('x', ['document', 'showcase']) };
  const p = plan(context); p.nodes[0].workflowVersion = 'unsupported'; assert.equal(planningFeasible(p, ['document', 'showcase'], ['document', 'showcase']), false);
});

test('existing conversation continues research into Designer, real document workflows and a structured version', async () => {
  const { mkdtemp, rm, readFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const { SessionRegistry } = await import('../dist/session-registry.js');
  const { createDraftRun } = await import('../dist/run-store.js');
  const { workflowInventory } = await import('../dist/workflow-store.js');
  const { listSolutionVersions, readSolutionFile } = await import('../dist/solution-versions.js');
  const root = await mkdtemp(join(tmpdir(), 'native-design-flow-'));
  const registry = new SessionRegistry(root, root, undefined, { search: async () => [], model: async () => ({ text: actionMarkdown({ action: 'submit_research', summary: 'Exhibition research', requirements: ['public exhibition'], deliverables: ['document', 'showcase'], assumptions: [], findings: [], limitations: ['Concept proposal'] }) }), designModel: async messages => fakeDesigner(messages) });
  try {
    await registry.initialize(); const session = await registry.create('Exhibition', 'sample'); await createDraftRun(root, session.id, 'Exhibition', 'sample');
    await registry.execute(session.id, 'sample', 'Design an exhibition description and showcase; no media needed', () => {});
    const status = JSON.parse(await readFile(join(root, 'runs/sample/run-state.json'), 'utf8'));
    assert.equal(status.nativeStatus, 'delivered'); assert.equal(status.status, 'completed');
    const versions = await listSolutionVersions(root, 'sample'); assert.equal(versions.length, 1);
    assert.match((await readSolutionFile(root, 'sample', versions[0].id, 'design.md')).bytes.toString(), /Complete exhibition proposal/);
    assert.match(await readFile(join(root, 'runs/sample/final/00-index.html'), 'utf8'), /<html/);
    const workflow = await workflowInventory(root, 'sample'); assert.ok(workflow.some(e => e.actor === 'Designer' && e.status === 'completed'));
    const graph = workflow.find(e => e.planningGraph)?.planningGraph;
    assert.equal(graph.phase, 'delivered'); assert.equal(graph.frozen, true);
    assert.equal(graph.nodes.filter(n => n.kind !== 'decision' && n.status === 'succeeded').length, 2);
    assert.ok(graph.edges.some(e => e.kind === 'dependency'));
    await registry.dispose(); await registry.initialize();
    assert.deepEqual((await workflowInventory(root, 'sample')).find(e => e.planningGraph).planningGraph, graph); assert.ok(workflow.some(e => e.actor === 'Builder' && e.status === 'completed'));
    const summary = workflow.find(e => e.nativeCompletion)?.nativeCompletion;
    assert.equal(summary.outcome, 'delivered'); assert.equal(summary.modelCalls.designer, 6);
    assert.equal(summary.reportedTokens, null); assert.equal(summary.durationMs, null);
    assert.equal(summary.deliverables.length, 2);
    assert.ok(workflow.some(e => e.label === '规划动作已执行'));
    assert.ok(workflow.some(e => e.label === '完备性评估'));
    assert.ok(workflow.some(e => e.label === '预测误差与经验'));
    assert.ok(!workflow.some(e => e.id.endsWith('-model-wait')));
    assert.equal(registry.busy, false);
    await registry.dispose();
  } finally { await registry.dispose(); await rm(root, { recursive: true, force: true }); }
});

test('real image workflow checks dimensions and hashes, and showcase escapes model content', async () => {
  const { mkdtemp, rm, readFile, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const { default: sharp } = await import('sharp');
  const { nativeWorkflows } = await import('../dist/native/workflows.js');
  const root = await mkdtemp(join(tmpdir(), 'native-workflows-'));
  try {
    const workflows = nativeWorkflows(root, 'task', async request => {
      assert.equal(request.size, '256x256');
      return { bytes: await sharp({ create: { width: 256, height: 256, channels: 3, background: 'red' } }).png().toBuffer() };
    });
    const image = { id: 'image', kind: 'image', contentSpec: { title: 'A study', prompt: 'A red study', width: 256, height: 256 } };
    const output = await workflows.image.execute(image, {}, new AbortController().signal);
    assert.equal(await workflows.image.verify(image, output), true);
    const page = { id: 'showcase', kind: 'showcase', contentSpec: { title: '<script>title</script>', content: '<script>body</script>' } };
    const htmlOutput = await workflows.showcase.execute(page, { image: output.file }, new AbortController().signal);
    const html = await readFile(join(root, htmlOutput.file.path), 'utf8');
    assert.doesNotMatch(html, /<script>/); assert.match(html, /&lt;script&gt;/); assert.match(html, /<img/);
    await writeFile(join(root, output.file.path), 'corrupted');
    assert.equal(await workflows.image.verify(image, output), false);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('invalid review gives actionable Markdown feedback and preserves the rejected text for repair', async () => {
  let turns = 0, sawRejected = false, savedRejected = false;
  const final = await runDesigner({ state: baseline(), supportedKinds: ['document', 'showcase'], signal: new AbortController().signal, save: async state => { savedRejected ||= Boolean(state.design?.rejectedAction); }, model: async messages => {
    turns++;
    if (turns === 2) return { text: '# record_review\n## dimension\nbreadth\n## check: requirements-covered\n### score\n1\n### evidence\nnode:ghost' };
    if (turns === 3) { assert.match(messages.at(-1).content, /unknown evidence node:ghost/); assert.match(messages.at(-1).content, /node:document/); assert.match(messages.at(-1).content, /Rejected Markdown action/); sawRejected = true; }
    return fakeDesigner(messages);
  } });
  assert.equal(final.phase, 'plan_ready'); assert.equal(savedRejected, true); assert.equal(sawRejected, true);
  assert.equal(final.design.rejectedAction, undefined);
});


test('prediction reflection is required before freezing and gaps feed back into Markdown context', async () => {
  let blockedFinalize = false;
  const final = await runDesigner({ state: baseline(), supportedKinds: ['document', 'showcase'], signal: new AbortController().signal, save: async () => {}, model: async messages => {
    const context = messages.at(-1).content;
    assert.match(context, /# Current gaps/); assert.match(context, /# Prediction and evaluation history/);
    if (context.includes('Reflection required: yes') && !blockedFinalize) { blockedFinalize = true; return { text: '# finalize_plan' }; }
    if (context.includes('Reflection required: yes') && blockedFinalize) assert.match(context, /Complete # reflect_prediction/);
    return fakeDesigner(messages);
  } });
  assert.equal(blockedFinalize, true); assert.equal(final.phase, 'plan_ready');
  assert.ok(final.design.events.some(e => e.label === '规划动作未通过校验'));
});

test('a predicted multi-action response applies only its first action, never its speculative reviews or freeze', async () => {
  const { firstDesignAction } = await import('../dist/native/designer.js');
  let turn = 0, tailNotExecuted = false;
  const final = await runDesigner({ state: baseline(), supportedKinds: ['document', 'showcase'], signal: new AbortController().signal, save: async () => {}, model: async messages => {
    turn++;
    if (turn === 1) return { text: fakeDesigner(messages).text + '\n# record_review\n## dimension\nbreadth\n# reflect_prediction\n## difference\nPredicted\n# finalize_plan' };
    if (turn === 2) { const context = messages.at(-1).content; assert.match(context, /Only the FIRST action was applied/); assert.match(context, /Reviewed: \n/); assert.match(context, /Revision: 1/); tailNotExecuted = true; }
    return fakeDesigner(messages);
  } });
  assert.equal(final.phase, 'plan_ready'); assert.equal(tailNotExecuted, true); assert.equal(final.design.calls, 6);
  const fenced = '# replace_plan\n## scope\n```text\n# finalize_plan\n```';
  assert.equal(firstDesignAction(fenced).trailing, false);
});

test('inline three-dimensional Markdown review is committed atomically before reflection', async () => {
  let rejected = false, afterBatch = false;
  const final = await runDesigner({ state: baseline(), supportedKinds: ['document', 'showcase'], signal: new AbortController().signal, save: async state => {
    if (state.design?.rejectedAction?.error.includes('ghost')) { rejected = true; assert.deepEqual(state.reviews, {}); }
  }, model: async messages => {
    const text = messages.at(-1).content;
    if (!text.includes('Revision: 1')) return fakeDesigner(messages);
    if (text.includes('Reviewed: \n')) {
      return { text: `# record_review
## dimension: breadth
## check: requirements-covered
### score: 1
### evidence: node:document: Requirement covered.
## check: deliverables-covered
### score
1
### evidence
plan:nodes: Required outputs are present.
## dimension：depth
## check: alternatives-tradeoffs-risks
### score：1
### evidence：decision:concept: Alternatives and tradeoffs are explained.
## dimension: detail
## check: executable-specifications
### score: 1
### evidence: node:${rejected ? 'document' : 'ghost'}: Concrete content is available.` };
    }
    assert.match(text, /Reviewed: breadth,depth,detail/); afterBatch = true;
    return fakeDesigner(messages);
  } });
  assert.equal(rejected, true); assert.equal(afterBatch, true); assert.equal(final.phase, 'plan_ready');
  assert.equal(final.design.predictions[0].difference.length > 0, true);
});
