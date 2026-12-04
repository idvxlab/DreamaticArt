import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'vite';
import { browserExecutable } from '../../../scripts/browser-executable.mjs';

test('existing summary component renders native incomplete and delivered outcomes with honest unknowns', { timeout: 30000 }, async t => {
  const executablePath = await browserExecutable(); if (!executablePath) { t.skip('Chromium unavailable'); return; }
  const root = fileURLToPath(new URL('..', import.meta.url));
  const component = fileURLToPath(new URL('../src/components/CompletionSummary.tsx', import.meta.url));
  const i18n = fileURLToPath(new URL('../src/i18n.tsx', import.meta.url));
  const summary = { schemaVersion: 2, engine: 'dreamatic-native', taskId: 't', outcome: 'blocked', modelCalls: { researcher: 3, designer: 5 }, reportedTokens: null, unreportedModelCalls: 8, imageCalls: 1, imageUsage: 'not_collected', durationMs: null, deliverables: [{ kind: 'document', path: 'runs/p/artifacts/design.md', label: 'Concept description' }] };
  const entry = 'virtual:native-summary';
  const bundle = await build({ root, configFile: false, logLevel: 'silent', esbuild: { jsx: 'automatic' }, plugins: [{ name: 'native-summary', resolveId: id => id === entry ? entry : undefined, load: id => id === entry ? `import React from 'react';import {createRoot} from 'react-dom/client';import {CompletionSummary} from ${JSON.stringify(component)};import {I18nProvider} from ${JSON.stringify(i18n)};const root=createRoot(document.getElementById('root'));const base=${JSON.stringify(summary)};window.renderOutcome=(outcome)=>root.render(React.createElement(I18nProvider,null,React.createElement(CompletionSummary,{summary:{...base,outcome}})));window.renderOutcome('blocked');` : undefined }], build: { write: false, minify: false, rollupOptions: { input: entry } } });
  const js = bundle.output.find(item => item.type === 'chunk').code;
  const server = createServer((req, res) => { if (req.url === '/app.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(js); } else { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><div id="root"></div><script type="module" src="/app.js"></script>'); } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath, headless: true }); t.after(() => browser.close());
  const page = await browser.newPage({ locale: 'en-US' }); page.setDefaultTimeout(7000);
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.getByText('Runtime Summary', { exact: true }).waitFor();
  let text = await page.locator('.completion-summary').innerText();
  assert.match(text, /blocked/); assert.match(text, /Unknown/); assert.doesNotMatch(text, /Design task completed/);
  assert.match(text, /Image usage is not collected/);
  assert.equal(await page.getByRole('link', { name: 'Concept description' }).count(), 1);
  await page.evaluate(() => window.renderOutcome('delivered'));
  await page.getByText('Design task completed', { exact: true }).waitFor();
  text = await page.locator('.completion-summary').innerText(); assert.match(text, /Unknown/);
});
