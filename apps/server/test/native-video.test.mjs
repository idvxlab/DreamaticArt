import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nativeVideoAvailable, validateVideoPlan, videoSpecification } from '../dist/native/video.js';
import { nativeWorkflows, byteHash } from '../dist/native/workflows.js';
import { mediaCommand } from '../dist/video-media.js';
import { commitNativeDelivery, listSolutionVersions } from '../dist/solution-versions.js';
const env = { DREAMATIC_VIDEO_ENABLED: 'true', DREAMATIC_VIDEO_MODEL: 'fixture', DREAMATIC_VIDEO_API_KEY: 'fake', DREAMATIC_VIDEO_MAX_TOTAL_SECONDS: '3' };
const node = () => ({ id: 'video', kind: 'video', contentSpec: { title: 'Motion', prompt: 'Blue scene', mode: 'text', duration: 2, ratio: '4:3', resolution: '480p' }, inputs: [] });
test('video preflight respects enabled state, exact capability binding and total budgets', () => {
  assert.equal(nativeVideoAvailable({}), false);
  assert.equal(nativeVideoAvailable(env), true);
  assert.equal(videoSpecification(node(), env).generate_audio, false);
  assert.throws(() => videoSpecification({ ...node(), inputs: [{ name: 'reference' }] }, env), /text mode/);
  assert.throws(() => validateVideoPlan({ nodes: [node(), { ...node(), id: 'second' }] }, env), /duration budget/);
  const declared = { ...env, DREAMATIC_VIDEO_CAPABILITIES: JSON.stringify({ baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'fixture', capabilities: { textToVideo: false } }) };
  assert.equal(nativeVideoAvailable(declared), false);
  assert.throws(() => videoSpecification(node(), { ...env, DREAMATIC_VIDEO_CAPABILITIES: JSON.stringify({ baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'fixture', capabilities: { durations: [5] } }) }), /declared capability/);
});
test('native video produces verified playable output, showcase media and structured version', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'native-video-')), root = join(workspace, 'runs', 'project');
  const old = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]));
  Object.assign(process.env, env);
  try {
    await mkdir(join(root, 'artifacts'), { recursive: true });
    const path = join(root, 'artifacts/source.mp4');
    await mediaCommand('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=640x480:r=12', '-t', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path]);
    const bytes = await readFile(path); let calls = 0;
    const workflows = nativeWorkflows(root, 'task', undefined, async options => {
      calls++; assert.equal(options.request.duration, 2); assert.equal(options.request.content[0].text, 'Blue scene');
      return { status: 'succeeded', path: 'artifacts/source.mp4', digest: byteHash(bytes) };
    });
    const output = await workflows.video.execute(node(), {}, new AbortController().signal);
    assert.equal(await workflows.video.verify(node(), output), true);
    assert.equal(await workflows.video.verify({ ...node(), contentSpec: { ...node().contentSpec, duration: 8 } }, output), false);
    const pageNode = { id: 'showcase', kind: 'showcase', contentSpec: { title: 'Motion', content: 'Demo' } };
    const page = await workflows.showcase.execute(pageNode, { motion: output.file }, new AbortController().signal);
    const html = await readFile(join(root, page.file.path), 'utf8');
    assert.match(html, /<video controls/); assert.match(html, /media-src 'self'/);
    await commitNativeDelivery(workspace, 'project', { taskId: 'task', planHash: 'a'.repeat(64), executionSpecHash: 'b'.repeat(64), title: 'Motion', requirementVersion: 'r', research: 'Research', design: 'Design', artifacts: [{ id: 'video', kind: 'video', ...output.file }, { id: 'showcase', kind: 'showcase', ...page.file }] });
    const versions = await listSolutionVersions(workspace, 'project');
    assert.equal(versions[0].videos.length, 1); assert.equal(calls, 1);
  } finally { for (const [k, v] of Object.entries(old)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } await rm(workspace, { recursive: true, force: true }); }
});

test('Builder reconciles only registered recoverable workflows and unblocks downstream without a fresh execute', async () => {
  const { buildPlan } = await import('../dist/native/builder.js');
  const { hash } = await import('../dist/native/validation.js');
  const makeNode = (id, kind) => ({ ...node(), id, kind, requirementIds: ['r1'], decisionIds: [], deliverable: true, required: true, workflowRef: kind, workflowVersion: '1', parameters: {}, inputs: [], outputs: [{ name: 'file', type: kind }], acceptance: [{ id: 'file-valid', mode: 'automatic', parameters: {} }] });
  const video = makeNode('video', 'video'), page = makeNode('page', 'showcase');
  page.inputs = [{ name: 'movie', type: 'video' }];
  const plan = { schemaVersion: 1, requirementVersion: 'r', contractVersion: 'c', scope: 'Motion', requirements: ['r1'], decisions: [], nodes: [video, page], edges: [{ from: 'video', output: 'file', to: 'page', input: 'movie' }] };
  let reconciled = 0;
  const key = hash({ executionSpecHash: 'spec', node: video, inputs: {} });
  const records = { video: { status: 'running', key, attempts: 1 }, page: { status: 'blocked', key: '', attempts: 0 } };
  const result = await buildPlan({ plan, executionSpecHash: 'spec', records, concurrency: 1, signal: new AbortController().signal, save: async () => {}, workflows: {
    video: { version: '1', execute: async () => { throw new Error('must not freshly execute'); }, reconcile: async () => { reconciled++; return { file: { path: 'movie.mp4', digest: 'hash', type: 'video' } }; }, verify: async () => true },
    showcase: { version: '1', execute: async () => ({ file: { path: 'page.html', digest: 'hash2', type: 'showcase' } }), verify: async () => true },
  } });
  assert.equal(reconciled, 1); assert.equal(result.page.status, 'succeeded');
});

test('Markdown video specifications round-trip into typed dependency DAG', async () => {
  const { parseDesignAction, createContract } = await import('../dist/native/designer.js');
  const { actionMarkdown } = await import('../dist/native/markdown.js');
  const contract = createContract('brief', ['video']);
  const plan = { schemaVersion: 1, requirementVersion: contract.requirementVersion, contractVersion: contract.version, scope: 'Motion', requirements: ['r1'], decisions: [], nodes: [{ ...node(), requirementIds: ['r1'], decisionIds: [], deliverable: true, required: true, workflowRef: 'video', workflowVersion: '1', parameters: {}, outputs: [{ name: 'file', type: 'video' }], acceptance: [{ id: 'file-valid', mode: 'automatic', parameters: {} }] }], edges: [] };
  const markdown = actionMarkdown({ action: 'replace_plan', prediction: 'Concrete motion parameters', plan });
  const parsed = parseDesignAction(markdown, { planRevision: 0, contract, research: { requirements: ['brief'] } });
  assert.equal(parsed.plan.nodes[0].contentSpec.duration, 2);
  assert.equal(parsed.plan.nodes[0].contentSpec.mode, 'text');
  assert.equal(parsed.plan.nodes[0].contentSpec.ratio, '4:3');
  assert.equal(videoSpecification(parsed.plan.nodes[0], env).resolution, '480p');
});
