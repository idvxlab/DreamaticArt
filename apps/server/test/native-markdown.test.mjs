import test from 'node:test';
import assert from 'node:assert/strict';
import { sections, actionDocument } from '../dist/native/markdown.js';
import { parseResearchAction } from '../dist/native/researcher.js';
import { parseDesignAction, createContract } from '../dist/native/designer.js';
import { validatePlan } from '../dist/native/validation.js';
test('Markdown preserves quoted prose, multiline content and fenced pseudo-headings', () => {
  const text = '# replace_plan\n\n## scope\nA "quoted" concept\n\n## prediction\nCover requirement\n\n## decision: c\nChoose an approach\n\n## artifact: document\n### kind\ndocument\n### requirements\n- r1\n### decisions\n- c\n### title\nA title\n### content\nLine one with "quotes" and \\slashes.\n\n```text\n## not-a-field\n### not-a-property\n```\n\n#### Detail\nMore prose.\n### alternatives\nA or B\n### tradeoffs\nTradeoff\n### risks\nRisk';
  const state = { planRevision: 7, contract: createContract('r', ['document']), research: { requirements: ['r'] } };
  const action = parseDesignAction(text, state);
  assert.equal(action.baseRevision, 7); assert.equal(action.plan.contractVersion, state.contract.version);
  assert.match(action.plan.nodes[0].contentSpec.content, /## not-a-field/);
  assert.match(action.plan.nodes[0].contentSpec.content, /"quotes"/); validatePlan(action.plan);
  assert.equal(actionDocument('```markdown\n# finalize_plan\n```').name, 'finalize_plan');
});
test('ambiguous, truncated and invalid dependency documents do not become executable plans', () => {
  assert.throws(() => sections('## scope\nA\n## scope\nB', 2), /Duplicate/);
  assert.throws(() => sections('## scope\n```text\nunfinished', 2), /Unclosed/);
  assert.throws(() => actionDocument('# finalize_plan\n# replace_plan'), /exactly one/);
  const state = { planRevision: 0, contract: createContract('r', ['document']), research: { requirements: ['r'] } };
  assert.throws(() => parseDesignAction('# replace_plan\n## prediction\nTest\n## scope\nScope\n## artifact: document\n### kind\ndocument\n### depends\n- missing', state), /Missing Markdown section/);
});
test('research hands off human readable claims with real numbered evidence', () => {
  const source = { id: 1, title: 'Source', url: 'https://example.com', accessedAt: '2026-12-04', verification: 'search_snippet' };
  const result = parseResearchAction('# submit_research\n## summary\nA "quoted" brief\n## requirements\n- A public exhibition\n## deliverables\n- document\n- showcase\n## findings\nA relevant claim [1].\n## assumptions\n- Indoor\n## limitations\n- Snippet only', [source]);
  assert.match(result.report, /A "quoted" brief/); assert.deepEqual(result.deliverables, ['document','showcase']);
  assert.match(result.report, /## References/); assert.match(result.report, /\[1\]/);
});

test('research deliverable labels tolerate standard Markdown without guessing unsupported capabilities', async () => {
  const { researchDeliverables } = await import('../dist/native/research-deliverables.js');
  assert.deepEqual(researchDeliverables('- `document`: 设计说明\n1. **image** — 外观图\n2) showcase（展示页面）\n+ images'), ['document','image','showcase']);
  assert.deepEqual(researchDeliverables('- 设计说明文档\n- 效果图\n- 展示页面'), ['document','image','showcase']);
  assert.deepEqual(researchDeliverables('- document/image/showcase'), ['document','image','showcase']);
  assert.throws(() => researchDeliverables('- interactive prototype'), /unsupported item.*interactive prototype/);
  assert.throws(() => researchDeliverables(''), /list requested types/);
});

test('unknown research source diagnostics identify offending and available IDs', () => {
  assert.throws(() => parseResearchAction('# submit_research\n## summary\nA summary\n## requirements\n- A requirement\n## findings\nA claim [99]', [{ id: 1, title: 'Source', url: 'https://example.com', accessedAt: '2026-12-04' }]), /Unknown evidence source: \[99\].*Available source IDs: \[1\]/);
});

test('inline and block review fields accept equivalent Markdown but reject duplicate or unknown dimensions', async () => {
  const { parseMarkdownReviews } = await import('../dist/native/review-markdown.js');
  const text = '# record_review\n## dimension: breadth\n## check: coverage\n### score: 0.5\n### evidence: plan:requirements: Some requirements need details.\n```text\n## dimension: fake\n### score: 99\n```';
  const reviews = parseMarkdownReviews(text, 'current-hash');
  assert.equal(reviews.length, 1); assert.equal(reviews[0].dimension, 'breadth'); assert.equal(reviews[0].items[0].score, .5); assert.equal(reviews[0].planHash, 'current-hash');
  assert.match(reviews[0].items[0].evidence, /dimension: fake/);
  assert.throws(() => parseMarkdownReviews(text + '\n## dimension: breadth', 'hash'), /Missing Markdown section|Duplicate review/);
  assert.throws(() => parseMarkdownReviews('# record_review\n## dimension: quality', 'hash'), /Unknown review dimension/);
});
