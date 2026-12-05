import test from 'node:test';
import assert from 'node:assert/strict';
import { parseResearchAction, runResearch, emptyResearch } from '../dist/native/researcher.js';
const source = id => ({ id, title: 'Source ' + id, url: 'https://example.test/' + id, excerpt: 'Source snippet', accessedAt: '2026-12-05', verification: 'search_snippet' });
const report = body => '# submit_research\n## summary\nCruise research\n## requirements\n- Cruise concept\n## deliverables\n- document\n- image\n- showcase\n## assumptions\n- Feasibility remains provisional\n## findings\n' + body + '\n## limitations\n- Concept only';
const paragraphs = ['关于动力与环保：已有调研参考 [9][10][19][17][20]。', '关于空间布局与流线：建议研究独立通道。', '关于探险设施：建议组织月池与ROV叙事。', '关于智能体验：建议探索智能环境适配。'];
const sources = Array.from({ length: 21 }, (_, i) => source(i + 1));
test('four-paragraph incident reports all missing locations without inventing unknown IDs', () => {
  const raw = report(paragraphs.join('\n\n'));
  let error; try { parseResearchAction(raw, sources); } catch (e) { error = e; }
  assert.ok(error); assert.match(error.message, /Missing evidence citations/);
  for (const index of [2,3,4]) assert.match(error.message, new RegExp('findings paragraph ' + index));
  assert.doesNotMatch(error.message, /findings paragraph 1|Unknown evidence source/);
  assert.match(error.message, /空间布局/); assert.match(error.message, /## assumptions/); assert.match(error.message, /## design_implications/);
  assert.match(error.message, /Do not guess citations/);
});
test('unknown IDs stay strict, mixed missing/invalid paragraphs yield one actionable report', () => {
  assert.throws(() => parseResearchAction(report('Unsupported ID [99].'), [source(1)]), /Unknown evidence source: \[99\].*Available source IDs: \[1\].*findings paragraph 1/);
  assert.throws(() => parseResearchAction(report('Uncited finding.\n\nWrong reference [99].'), [source(1)]), error => {
    assert.match(error.message, /Unknown evidence source: \[99\]/); assert.match(error.message, /Missing evidence citations: findings paragraph 1/); return true;
  });
  assert.throws(() => parseResearchAction(report('A factual claim.'), []), /Missing evidence citations/);
});
test('explicit design implications are retained separately without becoming confirmed facts', () => {
  const raw = report(paragraphs[0]) + '\n## design_implications\n' + paragraphs.slice(1).join('\n\n');
  const parsed = parseResearchAction(raw, sources);
  for (const paragraph of paragraphs.slice(1)) assert.ok(parsed.report.includes(paragraph));
  assert.match(parsed.report, /设计启示与建议（模型推导，未经外部验证）/);
  assert.match(parsed.report, /不是调研事实或用户已确认要求/);
  assert.deepEqual(parsed.requirements, ['Cruise concept']);
  assert.ok(parsed.report.indexOf('## References') > parsed.report.indexOf('设计启示与建议'));
  assert.throws(() => parseResearchAction(report('A finding [1].') + '\n## design_implications\nSuggestion [99]', [source(1)]), /Unknown evidence source: \[99\].*design_implications paragraph 1/);
});
test('model correction receives precise feedback and succeeds without a new search or weakened gate', async () => {
  const initial = emptyResearch(); initial.sources = sources; initial.searches = 6;
  let calls = 0, saved;
  const final = await runResearch({ state: initial, signal: new AbortController().signal, save: async s => { saved = structuredClone(s); }, search: async () => { throw new Error('unnecessary search'); }, model: async messages => {
    calls++;
    if (calls === 1) return { text: report(paragraphs.join('\n\n')) };
    assert.match(messages.at(-1).content, /Missing evidence citations/); assert.match(messages.at(-1).content, /findings paragraph 4/);
    assert.match(messages[0].content, /cite each paragraph independently/);
    return { text: report(paragraphs[0]) + '\n## design_implications\n' + paragraphs.slice(1).join('\n\n') };
  } });
  assert.equal(calls, 2); assert.equal(final.searches, 6); assert.equal(final.calls, 2);
  assert.equal(saved.rejectedAction, undefined); assert.ok(final.report.includes(paragraphs[3]));
});
test('three unsupported reports still stop and preserve the exact rejected Markdown', async () => {
  const initial = emptyResearch(); initial.sources = [source(1)]; initial.searches = 1;
  const raw = report('A finding [1].\n\nUnsupported engineering assertion.'); let saved;
  await assert.rejects(runResearch({ state: initial, signal: new AbortController().signal, save: async s => { saved = structuredClone(s); }, model: async () => ({ text: raw }) }), /non-progress.*Missing evidence citations/);
  assert.equal(saved.calls, 3); assert.equal(saved.rejectedAction.markdown, raw);
  assert.match(saved.rejectedAction.error, /findings paragraph 2/); assert.equal(saved.report, undefined);
});
