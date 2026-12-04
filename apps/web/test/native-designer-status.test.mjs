import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'vite';
import { browserExecutable } from '../../../scripts/browser-executable.mjs';

test('Designer waiting card shows elapsed time and public planning results in the existing conversation', { timeout: 30000 }, async t => {
  const executablePath = await browserExecutable(); if (!executablePath) { t.skip('Chromium unavailable'); return; }
  const root = fileURLToPath(new URL('..', import.meta.url));
  const component = fileURLToPath(new URL('../src/components/AgentPanel.tsx', import.meta.url));
  const i18n = fileURLToPath(new URL('../src/i18n.tsx', import.meta.url));
  const css = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8');
  const summary = { schemaVersion: 2, engine: 'dreamatic-native', taskId: 't', outcome: 'blocked', modelCalls: { researcher: 3, designer: 5 }, reportedTokens: null, unreportedModelCalls: 8, imageCalls: 1, imageUsage: 'not_collected', durationMs: null, deliverables: [{ kind: 'document', path: 'runs/p/artifacts/design.md', label: 'Concept description' }] };
  const entry = 'virtual:native-designer-status';
  const bundle = await build({ root, configFile: false, logLevel: 'silent', esbuild: { jsx: 'automatic' }, plugins: [{ name: 'native-designer-status', resolveId: id => id === entry ? entry : undefined, load: id => id === entry ? `import React from 'react';import {createRoot} from 'react-dom/client';import {AgentPanel} from ${JSON.stringify(component)};import {I18nProvider} from ${JSON.stringify(i18n)};const events=[{id:'wait',kind:'agent',agent:'designer',status:'running',actor:'Designer',label:'Designer',at:new Date(Date.now()-5000).toISOString(),output:'Waiting for model response; evaluating design coverage.'},{id:'result',stage:'planning',kind:'milestone',status:'completed',actor:'Designer',label:'规划初始化',detail:'读取固定需求与交付契约，差距从未评估状态开始；生成产物不参与规划循环。Revision 1: 3 nodes and 2 dependencies.'}];const props={timeline:[],workflow:events,streamingText:'',running:true,stopping:false,onSend:()=>{},onStop:()=>{},onAnswerClarification:()=>{},onDismissClarification:()=>{}};createRoot(document.getElementById('root')).render(React.createElement(I18nProvider,null,React.createElement(AgentPanel,props)));` : undefined }], build: { write: false, minify: false, rollupOptions: { input: entry } } });
  const js = bundle.output.find(item => item.type === 'chunk').code;
  const server = createServer((req, res) => { if (req.url === '/styles.css') { res.setHeader('Content-Type','text/css'); res.end(css); } else if (req.url === '/app.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(js); } else { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><link rel="stylesheet" href="/styles.css"><div id="root"></div><script type="module" src="/app.js"></script>'); } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath, headless: true }); t.after(() => browser.close());
  const page = await browser.newPage({ locale: 'en-US' }); page.setDefaultTimeout(7000);
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.locator('.workflow-agent-node').waitFor();
  const text = await page.locator('.workflow-agent-node').innerText();
  assert.match(text, /Waiting for model response/); assert.match(text, /[5-9]s/);
  assert.match(await page.locator('body').innerText(), /Revision 1: 3 nodes and 2 dependencies/);
  assert.doesNotMatch(text, /Assigned by Orchestrator/);
  for (const width of [1100, 375]) {
    await page.setViewportSize({ width, height: 950 });
    const event = page.locator('.workflow-node.kind-milestone');
    const geometry = await event.evaluate(element => {
      const node = element.getBoundingClientRect(), content = element.querySelector('.workflow-event-content').getBoundingClientRect(), card = element.querySelector('details').getBoundingClientRect(), icon = element.querySelector('.workflow-dot').getBoundingClientRect();
      return { children: element.children.length, width: node.width, contentWidth: content.width, cardWidth: card.width, cardX: card.x, iconRight: icon.right, right: card.right, nodeRight: node.right };
    });
    assert.equal(geometry.children, 2); assert.ok(geometry.cardWidth > 180, JSON.stringify(geometry));
    assert.ok(geometry.cardX > geometry.iconRight); assert.ok(geometry.right <= geometry.nodeRight + 1);
    await event.locator('summary').click();
    assert.match(await event.innerText(), /读取固定需求/);
    const detailWidth = await event.locator('.workflow-details').evaluate(element => element.getBoundingClientRect().width);
    assert.ok(detailWidth > 150, 'Expanded detail must not occupy the icon column');
    await event.locator('summary').click();
  }
  await page.screenshot({ path: '/tmp/dreamatic-designer-status-fixed.png', fullPage: true });
  await page.waitForTimeout(1100);
  assert.match(await page.locator('.workflow-agent-node').innerText(), /\d+s/);
});
