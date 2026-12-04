import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { parseVideoEditPlan, planVideoEdit } from '../dist/video-edit.js';
import { requestEditDecision } from '../dist/native/edit-call.js';

test('video Markdown planning rejects conflicting/unknown parameters and preserves inherited and false values', () => {
  assert.deepEqual(parseVideoEditPlan('# plan_video_edit\n## operation\nmute'), { operation: 'mute' });
  assert.deepEqual(parseVideoEditPlan('# plan_video_edit\n## operation\ntrim\n## start\n0.5\n## end\n2'), { operation: 'trim', start: 0.5, end: 2 });
  assert.deepEqual(parseVideoEditPlan('# plan_video_edit\n## operation\nregenerate\n## audio\nfalse'), { operation: 'regenerate', audio: false });
  for (const raw of [
    '# plan_video_edit\n## operation\ntrim\n## start\n2\n## end\n1',
    '# plan_video_edit\n## operation\nmute\n## duration\n5',
    '# plan_video_edit\n## operation\ncover\n## start\n1',
    '# plan_video_edit\n## operation\nregenerate\n## audio\nyes',
    '# plan_video_edit\n## operation\nregenerate\n## duration\n0',
    '# plan_video_edit\n## operation\nregenerate\n## duration\nNaN',
    '# plan_video_edit\n## operation\nregenerate\n## script\nrm anything',
    '# plan_video_edit\n## operation\nregenerate\n## ratio\n0:9',
  ]) assert.throws(() => parseVideoEditPlan(raw));
  assert.throws(() => parseVideoEditPlan('# request_clarification\n## question\n请选择一个目标'), /Please clarify/);
});
test('bounded edit call records known/unknown usage and rejects late cancelled decisions', async () => {
  const events = [];
  const options = { system: 'Rules', context: '# Request\nChange', signal: new AbortController().signal, report: (event, usage) => events.push({ event, usage }) };
  assert.equal(await requestEditDecision({ ...options, model: async () => ({ text: '# plan', usage: { total_tokens: 0 } }) }), '# plan');
  assert.equal(events.at(-1).usage.tokens, 0);
  await assert.rejects(requestEditDecision({ ...options, model: async () => { throw new Error('network'); } }), /network/);
  assert.deepEqual(events.at(-1).usage, {});
  const controller = new AbortController();
  await assert.rejects(requestEditDecision({ ...options, signal: controller.signal, model: async () => { controller.abort(); return { text: '# plan' }; } }), { name: 'AbortError' });
  await assert.rejects(requestEditDecision({ ...options, context: 'x'.repeat(100001), model: async () => { throw new Error('must not request'); } }), /bounds/);
});
test('natural video planning uses native Markdown without tools and keeps local commands and clarification', async t => {
  let calls = 0, mode = 'trim';
  const server = createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const request = JSON.parse(raw); calls++; assert.equal(request.tools, undefined); assert.match(request.messages[1].content, /# Original request/);
    const content = mode === 'clarify' ? '# request_clarification\n## question\nUnsupported subtitle operation; clarify the goal.' : mode === 'modify' ? '# plan_video_edit\n## operation\nmodify' : '# plan_video_edit\n## operation\ntrim\n## start\n0\n## end\n1';
    res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content } }], usage: { total_tokens: 25 } }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const values = { DREAMATIC_API_KEY: 'fixture', DREAMATIC_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`, DREAMATIC_MODEL: 'fixture', DREAMATIC_MODEL_EDITOR: 'fixture', DREAMATIC_CONTEXT_WINDOW: '32768', DREAMATIC_MAX_TOKENS: '4096', DREAMATIC_VIDEO_ENABLED: 'false' };
  const previous = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]])); Object.assign(process.env, values);
  t.after(() => { for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const inputs = [{ id: 'source.mp4', kind: 'mp4', title: 'Source' }], signal = new AbortController().signal;
  assert.deepEqual(await planVideoEdit('', '/mute', inputs, signal), { operation: 'mute' }); assert.equal(calls, 0);
  assert.deepEqual(await planVideoEdit('', '只保留第一秒', inputs, signal), { operation: 'trim', start: 0, end: 1 });
  mode = 'clarify'; await assert.rejects(planVideoEdit('', '加上字幕', inputs, signal), /Please clarify/);
  mode = 'modify'; await assert.rejects(planVideoEdit('', '改变视频场景', inputs, signal), /verified videoEdit/);
  const before = calls;
  await assert.rejects(planVideoEdit('', '把两个视频拼接', [...inputs, ...inputs], signal), /one target/); assert.equal(calls, before);
  const controller = new AbortController(); controller.abort(); await assert.rejects(planVideoEdit('', '/mute', inputs, controller.signal), { name: 'AbortError' });
});
