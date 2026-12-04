import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'vite';
import { browserExecutable } from '../../../scripts/browser-executable.mjs';

test('clarification card allows detailed partial answers and more than ten questions', { timeout: 30000 }, async t => {
  const executablePath = await browserExecutable(); if (!executablePath) { t.skip('Chromium unavailable'); return; }
  const root = fileURLToPath(new URL('..', import.meta.url));
  const component = fileURLToPath(new URL('../src/components/AgentPanel.tsx', import.meta.url));
  const i18n = fileURLToPath(new URL('../src/i18n.tsx', import.meta.url));
  const summary = { schemaVersion: 2, engine: 'dreamatic-native', taskId: 't', outcome: 'blocked', modelCalls: { researcher: 3, designer: 5 }, reportedTokens: null, unreportedModelCalls: 8, imageCalls: 1, imageUsage: 'not_collected', durationMs: null, deliverables: [{ kind: 'document', path: 'runs/p/artifacts/design.md', label: 'Concept description' }] };
  const entry = 'virtual:native-designer-status';
  const bundle = await build({ root, configFile: false, logLevel: 'silent', esbuild: { jsx: 'automatic' }, plugins: [{ name: 'native-designer-status', resolveId: id => id === entry ? entry : undefined, load: id => id === entry ? `import React from 'react';import {createRoot} from 'react-dom/client';import {AgentPanel} from ${JSON.stringify(component)};import {I18nProvider} from ${JSON.stringify(i18n)};const questions=Array.from({length:12},(_,i)=>({id:'q'+i,header:'',question:'Detail question '+i,options:[],multiple:false,custom:true,required:true}));const props={timeline:[],workflow:[],streamingText:'',running:false,stopping:false,connected:true,clarification:{id:'round-1',title:'Clarify design intent',questions},onSend:()=>{},onStop:()=>{},onAnswerClarification:answers=>{window.submittedAnswers=answers;},onDismissClarification:()=>{}};createRoot(document.getElementById('root')).render(React.createElement(I18nProvider,null,React.createElement(AgentPanel,props)));` : undefined }], build: { write: false, minify: false, rollupOptions: { input: entry } } });
  const js = bundle.output.find(item => item.type === 'chunk').code;
  const server = createServer((req, res) => { if (req.url === '/app.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(js); } else { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><div id="root"></div><script type="module" src="/app.js"></script>'); } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath, headless: true }); t.after(() => browser.close());
  const page = await browser.newPage({ locale: 'en-US' }); page.setDefaultTimeout(7000);
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.getByText('Clarify design intent', { exact: true }).waitFor();
  assert.equal(await page.locator('.clarification-questions textarea').count(), 12);
  const submit = page.getByRole('button', { name: 'Submit answers' });
  assert.equal(await submit.isDisabled(), true);
  await page.locator('.clarification-questions textarea').first().fill('Audience: families\nExperience: quiet cultural exploration');
  assert.equal(await submit.isEnabled(), true);
  await submit.click();
  const answers = await page.evaluate(() => window.submittedAnswers);
  assert.match(answers.q0, /families\nExperience/); assert.equal(answers.q1, '');
});
