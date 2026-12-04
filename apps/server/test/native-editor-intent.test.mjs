import test from 'node:test';
import assert from 'node:assert/strict';
import { classifySolutionIntent, parseSolutionIntent } from '../dist/solution-intent.js';
import { requestModel } from '../dist/native/model-client.js';
import { modelConfig } from '../dist/native/model-config.js';
test('intent classification uses finite Markdown output and only offered candidates', async () => {
  const input = { prompt: '保留方案并补充说明', candidates: ['append', 'revise'], sources: ['design-v1'] };
  let calls = 0;
  const result = await classifySolutionIntent(input, { model: async messages => {
    calls++; assert.match(messages[1].content, /# User request/); assert.match(messages[1].content, /- append/);
    assert.doesNotMatch(messages[1].content, /"prompt":/);
    return { text: '# classify_intent\n## operations\n- append' };
  } });
  assert.deepEqual(result.candidates, ['append']); assert.equal(calls, 1);
  assert.deepEqual(parseSolutionIntent('# classify_intent\n## operations\n', input.candidates), []);
  assert.throws(() => parseSolutionIntent('# classify_intent\n## operations\n- delete', input.candidates), /Invalid intent candidate/);
  assert.throws(() => parseSolutionIntent('# classify_intent\n## operations\n- append\n- append', input.candidates), /Invalid intent candidate/);
  await assert.rejects(classifySolutionIntent({ ...input, candidates: ['delete'] }), /Invalid solution/);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(classifySolutionIntent(input, { signal: controller.signal, model: async () => { throw new Error('must not call'); } }), { name: 'AbortError' });
  const late = new AbortController();
  await assert.rejects(classifySolutionIntent(input, { signal: late.signal, model: async () => { late.abort(); return { text: '# classify_intent\n## operations\n- append' }; } }), { name: 'AbortError' });
});
test('role model configuration honors an explicit environment without changing process globals', () => {
  const config = modelConfig('editor', { DREAMATIC_API_KEY: 'fake', DREAMATIC_BASE_URL: 'https://example.test/v1', DREAMATIC_MODEL: 'fallback', DREAMATIC_MODEL_EDITOR: 'editing', DREAMATIC_MODEL_CAPABILITIES: JSON.stringify({ editing: { reasoning: false, maxTokensField: 'max_completion_tokens', contextWindow: 32768, maxTokens: 4096 } }) });
  assert.equal(config.maxTokensField, 'max_completion_tokens'); assert.equal(config.model, 'editing'); assert.equal(config.maxOutputTokens, 4096);
  assert.throws(() => modelConfig('editor', {}), /Configure reasoning/);
});
test('provider adapters encode bounded visual input in both protocols without domain tool messages', async () => {
  const config = { protocol: 'openai-completions', baseUrl: 'https://example.test/v1', apiKey: 'fake', model: 'vision', maxOutputTokens: 100, timeoutMs: 1000 };
  const messages = [{ role: 'user', content: '# Ordered materials\n- image-1', images: [{ data: 'YWJj', mimeType: 'image/png' }] }];
  let requests = 0;
  for (const protocol of ['openai-completions','openai-responses']) {
    await requestModel({ ...config, protocol, maxTokensField: 'max_completion_tokens' }, messages, new AbortController().signal, async (_url, init) => {
      requests++; const body = JSON.parse(init.body);
      if (protocol === 'openai-completions') { assert.equal(body.max_completion_tokens, 100); assert.equal(body.max_tokens, undefined); } else assert.equal(body.max_output_tokens, 100); assert.equal(body.tools, undefined);
      const content = (body.messages ?? body.input)[0].content;
      assert.equal(content[0].type, protocol === 'openai-responses' ? 'input_text' : 'text');
      assert.equal(content[1].type, protocol === 'openai-responses' ? 'input_image' : 'image_url');
      assert.equal(content[1].image_url?.url ?? content[1].image_url, 'data:image/png;base64,YWJj');
      return Response.json(protocol === 'openai-responses' ? { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '# decision' }] }] } : { choices: [{ finish_reason: 'stop', message: { content: '# decision' } }] });
    });
  }
  assert.equal(requests, 2);
  await assert.rejects(requestModel(config, [{ ...messages[0], images: Array(9).fill(messages[0].images[0]) }], new AbortController().signal), /Too many/);
  await assert.rejects(requestModel(config, [{ role: 'system', content: 'x', images: messages[0].images }], new AbortController().signal), /Invalid model image/);
});
