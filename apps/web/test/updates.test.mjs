import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { browserExecutable } from '../../../scripts/browser-executable.mjs';
import { readRuntimeConfig } from '../../server/dist/config-store.js';
test('desktop update tab preserves all system parameters, follows Settings styling and is absent on Web', { timeout: 60000 }, async t => {
 const executablePath = await browserExecutable(); if (!executablePath) { t.skip('Chromium unavailable'); return; }
 const home = await mkdtemp(join(tmpdir(), 'dreamatic-update-ui-')); t.after(() => rm(home, { recursive: true, force: true }));
 const config = await readRuntimeConfig(home, { DREAMATIC_DESKTOP: '1' });
 const webConfig = await readRuntimeConfig(home, {});
 const path = name => fileURLToPath(new URL(name, import.meta.url)), entry = 'virtual:update-settings-test.jsx';
 const bundle = await build({ root: path('..'), configFile: false, logLevel: 'silent', esbuild: { jsx: 'automatic' }, plugins: [{ name: 'update-settings-test', resolveId: id => id === entry ? entry : undefined, load: id => id === entry ? `import React,{useState}from'react';import{createRoot}from'react-dom/client';import{SettingsModal}from ${JSON.stringify(path('../src/components/SettingsModal.tsx'))};import{UpdateNotice}from ${JSON.stringify(path('../src/components/Updates.tsx'))};import{I18nProvider}from ${JSON.stringify(path('../src/i18n.tsx'))};import{registerUpdateFlush}from ${JSON.stringify(path('../src/update-state.ts'))};import ${JSON.stringify(path('../src/styles.css'))};registerUpdateFlush(async()=>{if(window.failSave)throw Error('Save failed')});function App(){const[open,setOpen]=useState(true);return <I18nProvider><UpdateNotice/><div className="app-shell"><textarea aria-label="Draft"/>{open&&<SettingsModal initial={window.dreamaticDesktop?${JSON.stringify(config)}:${JSON.stringify(webConfig)}} onSave={async()=>{}} onClose={()=>setOpen(false)}/>}</div></I18nProvider>}createRoot(document.getElementById('root')).render(<App/>);` : undefined }], build: { write: false, rollupOptions: { input: entry }, minify: false } });
 const js = bundle.output.find(x => x.type === 'chunk').code, css = bundle.output.find(x => x.type === 'asset' && x.fileName.endsWith('.css')).source;
 const server = createServer((req, res) => {
  if (req.url === '/bundle.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(js); return; }
  if (req.url === '/style.css') { res.setHeader('Content-Type', 'text/css'); res.end(css); return; }
  res.setHeader('Content-Type', 'text/html'); res.end('<html><link rel="stylesheet" href="/style.css"><div id="root"></div><script type="module" src="/bundle.js"></script></html>');
 });
 await new Promise(r => server.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => { server.closeAllConnections(); server.close(r); }));
 const { chromium } = await import('playwright-core'); const browser = await chromium.launch({ executablePath, headless: true }); t.after(() => browser.close());
 const context = await browser.newContext({ viewport: { width: 1100, height: 900 }, locale: 'zh-CN' });
 const page = await context.newPage(); page.setDefaultTimeout(6000);
 const requests = []; page.on('request', r => { if (r.url().includes('/api/update')) requests.push(r.url()); });
 await page.addInitScript(() => {
  window.updates = { downloads: 0, acks: [], state: { phase: 'available', visible: false, autoCheck: true, current: { version: '2.4.1', mode: 'desktop' }, release: { version: '2.4.2', notes: '更稳定的设计流程\n修复已知问题，优化使用体验。', releaseUrl: 'https://github.com/idvxlab/DreamaticArt/releases/tag/v2.4.2' }, lastCheck: Date.now(), draining: null } };
  window.dreamaticDesktop = { async update(action, value) {
   const u = window.updates;
   if (action === 'client') { if (value.ack) u.acks.push(value.ack); return; }
   if (action === 'install') { u.downloads++; u.state.phase = 'ready'; u.state.draining = 'drain-id'; }
   if (action === 'cancel') { u.state.phase = 'available'; u.state.draining = null; }
   if (action === 'auto') u.state.autoCheck = value;
   if (action === 'check') u.state.visible = true;
   if (['later', 'skip', 'dismiss'].includes(action)) u.state.visible = false;
   return structuredClone(u.state);
  } };
 });
 const url = `http://127.0.0.1:${server.address().port}`;
 await page.goto(url);
 const systemTitle = config.modules.find(m => m.id === 'system').title;
 // Use panel ids for language-independent comparison against the actual dev field contract.
 await page.locator('#config-tab-system').click();
 const system = page.locator('#config-panel-system'); await system.locator('summary').click();
 const expected = config.fields.filter(f => f.module === 'system').map(f => f.key).sort();
 assert.deepEqual((await system.locator('.config-env-key').allTextContents()).sort(), expected);
 assert.equal(await system.locator('.desktop-update-panel').count(), 0);
 const originalMarkup = await system.innerHTML();
 await page.locator('#config-tab-updates').click();
 await page.getByRole('switch').waitFor();
 assert.equal(await page.locator('.config-source').count(), 0);
 assert.equal(await page.getByRole('button', { name: '保存配置', exact: true }).count(), 0);
 assert.equal(await page.getByRole('textbox', { name: /token|令牌/i }).count(), 0);
 assert.equal(await page.evaluate(() => window.updates.downloads), 0);
 await page.screenshot({ path: '/private/tmp/dreamatic-desktop-updates-tab.png' });
 await page.setViewportSize({ width: 390, height: 844 });
 await page.waitForTimeout(250);
 assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
 const closeBox = await page.getByRole('button', { name: '关闭', exact: true }).boundingBox(); assert.ok(closeBox.y + closeBox.height <= 844);
 await page.screenshot({ path: '/private/tmp/dreamatic-desktop-updates-mobile.png' });
 await page.setViewportSize({ width: 1100, height: 900 });
 await page.getByRole('switch').click(); await page.waitForFunction(() => !window.updates.state.autoCheck);
 await page.locator('#config-tab-system').click(); await system.locator('summary').click(); assert.equal(await system.innerHTML(), originalMarkup);
 await page.locator('#config-tab-updates').click();
 await page.evaluate(() => { window.failSave = true; });
 await page.getByRole('button', { name: '下载并更新', exact: true }).click();
 await page.locator('.desktop-update-notice').getByRole('button', { name: '返回编辑', exact: true }).waitFor();
 await page.waitForTimeout(1700); assert.equal(await page.evaluate(() => window.updates.acks.length), 0);
 await page.screenshot({ path: '/private/tmp/dreamatic-desktop-update-notice.png' });
 await page.locator('.desktop-update-notice').getByRole('button', { name: '返回编辑', exact: true }).click();
 await page.waitForFunction(() => !document.querySelector('.app-shell').inert);
 await page.evaluate(() => { window.failSave = false; });
 // Hide the modal to create a real unsaved composer draft.
 await page.getByRole('button', { name: '关闭', exact: true }).click();
 await page.getByRole('textbox', { name: 'Draft', exact: true }).fill('Unsaved prompt');
 await page.evaluate(() => { window.updates.state.visible = true; });
 await page.getByRole('button', { name: '下载并更新', exact: true }).click();
 await page.waitForTimeout(1800); assert.equal(await page.evaluate(() => window.updates.acks.length), 0);
 assert.deepEqual(requests, []);
 const web = await browser.newPage({ locale: 'en-US' }); const webRequests = []; web.on('request', r => { if (r.url().includes('/api/update')) webRequests.push(r.url()); });
 await web.goto(url); await web.locator('#config-tab-system').click(); await web.waitForTimeout(1700);
 assert.equal(await web.locator('#config-tab-updates').count(), 0); assert.equal(await web.locator('.desktop-update-notice').count(), 0); assert.deepEqual(webRequests, []);
 assert.equal(await web.locator('#config-panel-system .config-env-key').count(), webConfig.fields.filter(f => f.module === 'system').length);
 assert.equal(await web.locator('#config-panel-system .config-env-key:visible').count(), webConfig.fields.filter(f => f.module === 'system' && ['DREAMATIC_SITE_URL', 'DREAMATIC_WORKSPACE', 'DREAMATIC_PREVENT_IDLE_SLEEP'].includes(f.key)).length);
});
