import { actionMarkdown } from '../dist/native/markdown.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SessionRegistry } from '../dist/session-registry.js';
import { createDraftRun } from '../dist/run-store.js';
import { workflowInventory } from '../dist/workflow-store.js';
import { projectFiles } from '../dist/project-files.js';
import { emptyResearch, runResearch, parseResearchAction } from '../dist/native/researcher.js';
const question = n => ({ action: 'ask_questions', title: '请确认需求', questions: [{ id: 'q' + n, question: '确认问题 ' + n, options: [{ label: '方向 A', description: '说明 A' }] }] });
const report = { action: 'submit_research', summary: '展览调研', requirements: ['公共展览'], assumptions: ['暂定室内'], findings: [], limitations: ['未核验外部证据'] };
test('existing sessions entry supports two native clarification rounds, preview and restart recovery', async () => {
  const root = await mkdtemp(join(tmpdir(), 'research-chat-'));
  let calls = 0;
  const deps = { search: async () => [], model: async () => ({ text: actionMarkdown(++calls <= 2 ? question(calls) : report) }) };
  let registry = new SessionRegistry(root, root, undefined, deps);
  try {
    await registry.initialize();
    const session = await registry.create('展览', 'sample');
    await createDraftRun(root, session.id, '展览', 'sample');
    await registry.execute(session.id, 'sample', '做一个公共展览', () => {});
    const first = registry.view(session.id).pendingClarification; assert.ok(first);
    await registry.dispose(); registry = new SessionRegistry(root, root, undefined, deps); await registry.initialize();
    assert.equal(registry.view(session.id).pendingClarification.id, first.id);
    await registry.execute(session.id, 'sample', '方向 A，面向成年人', () => {});
    assert.notEqual(registry.view(session.id).pendingClarification.id, first.id);
    await registry.execute(session.id, 'sample', '室内，面积一百平方米', () => {});
    assert.equal(registry.view(session.id).pendingClarification, undefined);
    const view = await workflowInventory(root, 'sample');
    assert.equal(view.filter(v => v.actor === 'User').length, 3);
    assert.ok(view.some(v => v.tool === 'search_sources' && v.status === 'completed'));
    assert.ok(view.some(v => v.artifactRefs?.some(p => p.endsWith('/research.md'))));
    const markdown = await readFile(join(root, 'runs/sample/context/native/tasks', session.id, 'research.md'), 'utf8');
    assert.match(markdown, /公共展览/); assert.match(markdown, /## References/);
    const state = JSON.parse(await readFile(join(root, 'runs/sample/run-state.json'), 'utf8'));
    assert.notEqual(state.status, 'completed'); assert.equal(state.nativeStatus, 'blocked');
    assert.equal(calls, 4);
    await registry.dispose(); registry = new SessionRegistry(root, root, undefined, deps); await registry.initialize();
    assert.equal(registry.view(session.id).messages.length, 6);
  } finally { await registry.dispose(); await rm(root, { recursive: true, force: true }); }
});
test('budget reservation is persisted before requests and remains counted after failure', async () => {
  const state = emptyResearch(); state.maxCalls = 1; let saved;
  await assert.rejects(runResearch({ state, signal: new AbortController().signal, save: async s => { saved = structuredClone(s); }, model: async () => { assert.equal(saved.calls, 1); assert.equal(saved.reservedCalls, 1); throw new Error('network failure'); } }), /network failure/);
  assert.equal(saved.calls, 1); assert.equal(saved.usage[0].usage, null);
  await assert.rejects(runResearch({ state: saved, signal: new AbortController().signal, save: async () => {}, model: async () => { throw new Error('must not call'); } }), /budget exhausted/);
});
test('unknown citations are rejected and searches remain snippets', async () => {
  assert.throws(() => parseResearchAction(actionMarkdown({ ...report, findings: [{ text: 'claim', sourceIds: [99] }] }), []), /Unknown evidence/);
  let turn = 0, saved;
  await runResearch({ state: emptyResearch(), signal: new AbortController().signal, save: async s => { saved = structuredClone(s); }, model: async () => ({ text: actionMarkdown(++turn === 1 ? { action: 'search_sources', query: 'public exhibition' } : { ...report, findings: [{ text: '参考案例', sourceIds: [1] }] }) }), search: async () => [{ title: 'Case', url: 'https://example.com', excerpt: 'snippet', verification: 'search_snippet', accessedAt: '2026-12-03' }] });
  assert.match(saved.report, /\[1\]/); assert.match(saved.report, /Search snippet/);
});

test('workspace ownership rejects a second writer and releases on dispose', async () => {
  const root = await mkdtemp(join(tmpdir(), 'research-lock-'));
  const first = new SessionRegistry(root, root), second = new SessionRegistry(root, root);
  try { await first.initialize(); await assert.rejects(second.initialize(), /live writer/); await first.dispose(); await second.initialize(); }
  finally { await second.dispose(); await rm(root, { recursive: true, force: true }); }
});
test('stopping keeps accepted conversation and duplicate request does not run again', async () => {
  const root = await mkdtemp(join(tmpdir(), 'research-stop-')); let started;
  const ready = new Promise(resolve => { started = resolve; });
  const registry = new SessionRegistry(root, root, undefined, { model: async (_messages, signal) => { started(); await new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })); return { text: '' }; } });
  try {
    await registry.initialize(); const session = await registry.create('Stop', 'sample'); await createDraftRun(root, session.id, 'Stop', 'sample');
    const execution = registry.execute(session.id, 'sample', 'brief', () => {}, [], 'request-1');
    const stopped = assert.rejects(execution, /aborted/); await ready; await registry.abort(session.id); await stopped;
    assert.equal(registry.view(session.id).running, false);
    await registry.execute(session.id, 'sample', 'brief', () => {}, [], 'request-1');
    assert.equal(registry.view(session.id).messages.filter(m => m.role === 'user').length, 1);
    const files = await projectFiles(root, 'sample'); assert.ok(files.some(f => f.path.endsWith('/research.md'))); assert.ok(files.some(f => f.path.endsWith('/run-summary.md')));
  } finally { await registry.dispose(); await rm(root, { recursive: true, force: true }); }
});

test('missing native model limits fail preflight without reserving or reporting a provider call', async () => {
  const keys = ['DREAMATIC_MODEL', 'DREAMATIC_MODEL_RESEARCHER', 'DREAMATIC_BASE_URL', 'DREAMATIC_API_KEY', 'DREAMATIC_CONTEXT_WINDOW', 'DREAMATIC_MAX_TOKENS', 'DREAMATIC_MODEL_CAPABILITIES'];
  const original = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  const { researcherConfig } = await import('../dist/native/researcher.js');
  try {
    process.env.DREAMATIC_MODEL = 'test-unknown-model'; delete process.env.DREAMATIC_MODEL_RESEARCHER;
    process.env.DREAMATIC_BASE_URL = 'https://example.invalid/v1'; process.env.DREAMATIC_API_KEY = 'test-only';
    delete process.env.DREAMATIC_CONTEXT_WINDOW; delete process.env.DREAMATIC_MAX_TOKENS; delete process.env.DREAMATIC_MODEL_CAPABILITIES;
    let saves = 0;
    await assert.rejects(runResearch({ state: emptyResearch(), signal: new AbortController().signal, save: async () => { saves++; } }), /DREAMATIC_CONTEXT_WINDOW.*DREAMATIC_MAX_TOKENS/);
    assert.equal(saves, 0);
    const root = await mkdtemp(join(tmpdir(), 'native-preflight-'));
    const registry = new SessionRegistry(root, root);
    try {
      await registry.initialize(); const session = await registry.create('Cruise', 'preflight');
      await createDraftRun(root, session.id, 'Cruise', 'preflight');
      await assert.rejects(registry.execute(session.id, 'preflight', 'Design a cruise ship', () => {}), /DREAMATIC_CONTEXT_WINDOW/);
      const state = JSON.parse(await readFile(join(root, 'runs/preflight/run-state.json'), 'utf8'));
      assert.equal(state.status, 'error'); assert.equal(state.nativeStatus, 'failed');
      const summary = JSON.parse(await readFile(join(root, 'runs/preflight/native/tasks', session.id, 'summary.json'), 'utf8'));
      assert.equal(summary.modelCalls.researcher, 0); assert.equal(summary.unreportedModelCalls, 0);
    } finally { await registry.dispose(); await rm(root, { recursive: true, force: true }); }

    process.env.DREAMATIC_CONTEXT_WINDOW = '32768'; process.env.DREAMATIC_MAX_TOKENS = '8192';
    assert.equal(researcherConfig().maxOutputTokens, 8192);
    process.env.DREAMATIC_MAX_TOKENS = '32768';
    assert.throws(() => researcherConfig(), /smaller/);
    delete process.env.DREAMATIC_CONTEXT_WINDOW; delete process.env.DREAMATIC_MAX_TOKENS;
    process.env.DREAMATIC_MODEL_CAPABILITIES = JSON.stringify({ 'test-unknown-model': { reasoning: false, contextWindow: 32768, maxTokens: 4096 } });
    assert.equal(researcherConfig().maxOutputTokens, 4096);
  } finally { for (const key of keys) if (original[key] === undefined) delete process.env[key]; else process.env[key] = original[key]; }
});

test('premature report triggers a real search, evidence revision and visible search history', async () => {
  let searches = 0, calls = 0, result;
  await runResearch({ state: emptyResearch(), signal: new AbortController().signal, save: async state => { result = structuredClone(state); }, search: async query => { searches++; assert.match(query, /公共展览/); return [{ title: 'Exhibition design', url: 'https://example.com/exhibition', excerpt: 'Reference case', verification: 'search_snippet', accessedAt: '2026-12-04' }]; }, model: async () => ({ text: actionMarkdown(++calls === 1 ? report : { ...report, findings: [{ text: '参考展览案例', sourceIds: [1] }] }) }) });
  assert.equal(searches, 1); assert.equal(calls, 2); assert.equal(result.searchLog[0].status, 'completed');
  assert.match(result.report, /检索执行记录/); assert.match(result.report, /\[1\]/);
});
test('search failures remain explicit and zero-result searches do not fabricate sources', async () => {
  let result;
  await runResearch({ state: emptyResearch(), signal: new AbortController().signal, save: async state => { result = structuredClone(state); }, search: async () => { throw new Error('Search unavailable'); }, model: async () => ({ text: actionMarkdown(report) }) });
  assert.equal(result.searches, 1); assert.equal(result.searchLog[0].status, 'failed'); assert.equal(result.sources.length, 0);
  assert.match(result.report, /Search unavailable/); assert.match(result.report, /尚无可用外部证据/);
});

test('duplicate searches reuse task evidence and search history is present in model context', async () => {
  let turns = 0, requests = 0, saved;
  await runResearch({ state: emptyResearch(), signal: new AbortController().signal, save: async s => { saved = structuredClone(s); }, search: async () => { requests++; return []; }, model: async messages => {
    turns++;
    if (turns > 1) assert.match(messages.at(-1).content, /Used 1\/12.*sources[\s\S]*exhibition layout/);
    return { text: turns <= 2 ? '# search_sources\n## query\nexhibition layout' : actionMarkdown(report) };
  } });
  assert.equal(requests, 1); assert.equal(saved.searches, 1); assert.equal(turns, 3);
});

test('independent search batch runs concurrently with stable source IDs and request timings', async () => {
  let active = 0, peak = 0, turns = 0, saved;
  await runResearch({ state: emptyResearch(), signal: new AbortController().signal, save: async s => { saved = structuredClone(s); }, search: async query => {
    active++; peak = Math.max(active, peak); await new Promise(resolve => setTimeout(resolve, query === 'layout zoning' ? 15 : 1)); active--;
    return [{ title: query, url: 'https://example.com/' + query.replace(' ', '-'), excerpt: 'Snippet', accessedAt: '2026-12-04', verification: 'search_snippet' }];
  }, model: async () => ({ text: ++turns === 1 ? '# search_sources\n## queries\n- layout zoning\n- accessibility standards' : actionMarkdown({ ...report, findings: [{ text: 'Evidence', sourceIds: [1, 2] }] }) }) });
  assert.equal(peak, 2); assert.equal(turns, 2); assert.equal(saved.sources[0].title, 'layout zoning');
  assert.deepEqual(saved.sources.map(s => s.id), [1, 2]); assert.ok(saved.searchLog.every(s => Number.isFinite(s.durationMs)));
});

test('repeated budget-exhausted searches stop before spending the entire model budget', async () => {
  const state = emptyResearch(); state.searches = state.maxSearches; let calls = 0;
  await assert.rejects(runResearch({ state, signal: new AbortController().signal, save: async () => {}, model: async () => { calls++; return { text: '# search_sources\n## query\nmore searches' }; }, search: async () => { throw new Error('must not reach search provider'); } }), /non-progress/);
  assert.ok(calls <= 3);
});

test('report validation errors retain Markdown and identify unsupported delivery items', async () => {
  let saved;
  await assert.rejects(runResearch({ state: emptyResearch(), signal: new AbortController().signal, save: async s => { saved = structuredClone(s); }, search: async () => [], model: async () => ({ text: '# submit_research\n## summary\nCruise research\n## requirements\n- Boutique cruise\n## deliverables\n- interactive prototype\n## findings\n' }) }), /unsupported item.*interactive prototype/);
  assert.match(saved.rejectedAction.markdown, /interactive prototype/);
  assert.match(saved.rejectedAction.error, /Supported types: document, image, video, showcase/);
  assert.equal(saved.calls, 3);
});

test('question cards accept more than five or ten questions, preserving layered prompts and working understanding', () => {
  const markdown = '# ask_questions\n## title\n逐层澄清\n## understanding\n已确认中型邮轮，文化细节未明确\n## unresolved\n- 谁是主要乘客\n' + Array.from({ length: 16 }, (_, i) => `## question: q${i}\n### text\n问题 ${i}：请说明该层需求及其影响`).join('\n');
  const action = parseResearchAction(markdown, []);
  assert.equal(action.pending.questions.length, 16); assert.equal(action.pending.questions[15].custom, true);
  assert.match(action.understanding, /文化细节/); assert.deepEqual(action.unresolved, ['谁是主要乘客']);
});

test('clarification continues beyond forty user turns without resetting lifetime usage or losing pending questions', async () => {
  const root = await mkdtemp(join(tmpdir(), 'research-many-rounds-')); let calls = 0;
  const registry = new SessionRegistry(root, root, undefined, { model: async messages => {
    assert.match(messages[0].content, /No question-count or clarification-round limit/);
    assert.match(messages.at(-1).content, /Clarification progress/);
    return { text: '# ask_questions\n## title\n继续深入\n## understanding\n意图逐步清晰，但当前体验细节仍待确认\n## unresolved\n- 当前体验细节\n## question: q' + (++calls) + '\n### text\n请进一步描述具体体验 ' + calls };
  } });
  try {
    await registry.initialize(); const session = await registry.create('Long dialogue', 'many'); await createDraftRun(root, session.id, 'Long dialogue', 'many');
    for (let i = 0; i < 42; i++) {
      await registry.execute(session.id, 'many', i ? '进一步解释第 ' + i + ' 个体验；其他问题还没确定' : '设计邮轮，意图尚不明确', () => {});
      assert.ok(registry.view(session.id).pendingClarification);
    }
    const snapshot = JSON.parse(await readFile(join(root, 'runs/many/native/tasks', session.id, 'snapshot.json'), 'utf8'));
    assert.equal(snapshot.phase, 'needs_input'); assert.equal(snapshot.research.calls, 42); assert.equal(snapshot.research.turnCalls, 1);
    assert.equal(snapshot.research.clarificationRound, 42); assert.equal(snapshot.research.clarificationHistory.length, 41);
    assert.equal(snapshot.research.report, undefined); assert.equal(registry.view(session.id).messages.length, 84);
  } finally { await registry.dispose(); await rm(root, { recursive: true, force: true }); }
});

test('declared unresolved intent prevents submitting research and long history stays durably intact', async () => {
  const { researchConversation } = await import('../dist/native/researcher.js');
  assert.throws(() => parseResearchAction('# submit_research\n## summary\nDraft\n## requirements\n- A design\n## unresolved\n- Audience unclear', []), /return ask_questions/);
  const state = emptyResearch(); state.messages = Array.from({ length: 100 }, (_, i) => ({ role: 'user', content: 'Turn ' + i + ' ' + 'detail '.repeat(200) }));
  const text = researchConversation(state); assert.match(text, /Earlier turns omitted/); assert.match(text, /Turn 99/);
  assert.ok(text.length < 61000); assert.equal(state.messages.length, 100);
});
