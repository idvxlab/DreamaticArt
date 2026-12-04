import test from 'node:test';
import assert from 'node:assert/strict';
import { modelFetch, ModelTransportError } from '../dist/native/model-transport.js';
import { requestModel } from '../dist/native/model-client.js';
const config = { protocol: 'openai-completions', baseUrl: 'https://model.example/v1', apiKey: 'secret-test', model: 'test', maxOutputTokens: 100, timeoutMs: 5000 };
const error = code => Object.assign(new TypeError('fetch failed: secret-test / private prompt'), { cause: Object.assign(new Error('sensitive'), { code }) });
test('known pre-connection failures retry within one bounded request', async () => {
  let calls = 0; const waits = [];
  const response = await modelFetch(new URL('https://model.example/v1/chat/completions'), { signal: new AbortController().signal }, async () => { if (++calls < 3) throw error('ECONNREFUSED'); return new Response('ok'); }, async ms => waits.push(ms));
  assert.equal(calls, 3); assert.deepEqual(waits, [500,1000]); assert.equal(await response.text(), 'ok');
});
test('ambiguous resets are not replayed and diagnostics never expose credentials or provider exception text', async () => {
  let calls = 0;
  await assert.rejects(requestModel(config, [], new AbortController().signal, async () => { calls++; throw error('ECONNRESET'); }), e => {
    assert.ok(e instanceof ModelTransportError); assert.equal(e.code, 'ECONNRESET'); assert.equal(e.stage, 'request');
    assert.match(e.message, /model.example/); assert.doesNotMatch(e.message, /secret-test|private prompt|sensitive/); return true;
  });
  assert.equal(calls, 1);
});
test('body failures include request ID and never resubmit a generation', async () => {
  let calls = 0;
  await assert.rejects(requestModel(config, [], new AbortController().signal, async () => {
    calls++; return new Response(new ReadableStream({ start(controller) { controller.error(error('UND_ERR_SOCKET')); } }), { headers: { 'x-request-id': 'req-body' } });
  }), e => { assert.equal(e.stage, 'body'); assert.equal(e.code, 'UND_ERR_SOCKET'); assert.match(e.message, /req-body/); return true; });
  assert.equal(calls, 1);
});
test('cancelled requests do not start retry traffic', async () => {
  const controller = new AbortController(); let calls = 0;
  await assert.rejects(modelFetch(new URL('https://model.example/v1'), { signal: controller.signal }, async () => { calls++; controller.abort(); throw error('ECONNREFUSED'); }, async () => { throw new Error('must not wait'); }), { name: 'AbortError' });
  assert.equal(calls, 1);
});

test('safe retries stop after three attempts and expose final code without leaking cause', async () => {
  let calls = 0;
  await assert.rejects(modelFetch(new URL('https://model.example/v1'), { signal: new AbortController().signal }, async () => { calls++; throw error('EAI_AGAIN'); }, async () => {}), e => {
    assert.equal(e.attempts, 3); assert.equal(e.code, 'EAI_AGAIN'); assert.doesNotMatch(e.message, /secret-test/); return true;
  });
  assert.equal(calls, 3);
});
test('TLS validation and unknown failures do not retry automatically', async () => {
  for (const code of ['CERT_HAS_EXPIRED', 'MODEL_NETWORK_ERROR']) {
    let calls = 0;
    await assert.rejects(modelFetch(new URL('https://model.example/v1'), { signal: new AbortController().signal }, async () => { calls++; throw error(code); }, async () => { throw new Error('must not wait'); }), e => e.code === code);
    assert.equal(calls, 1);
  }
});
