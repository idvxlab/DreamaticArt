import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'vite';
import { browserExecutable } from '../../../scripts/browser-executable.mjs';

test('overview renders current DAG, exposes dependencies and status, and remains usable on narrow screens', { timeout: 30000 }, async t => {
  const executablePath = await browserExecutable(); if (!executablePath) { t.skip('Chromium unavailable'); return; }
  const root = fileURLToPath(new URL('..', import.meta.url));
  const component = fileURLToPath(new URL('../src/components/ProjectOverview.tsx', import.meta.url));
  const i18n = fileURLToPath(new URL('../src/i18n.tsx', import.meta.url));
  const layoutModule = fileURLToPath(new URL('../src/planning-dag.ts', import.meta.url));
  const css = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8');
  const node = (id, kind, title, status = 'planned') => ({ id, sourceId: id.split(':')[1], kind, title, description: 'A public narrative with clear hierarchy.', requirements: ['r1'], status, deliverable: kind !== 'decision' });
  const graph = { projectId: 'p', taskId: 'task', phase: 'building', revision: 2, frozen: true, nodes: [node('decision:hero', 'decision', 'Narrative decision'), node('artifact:hero','image','空间主视觉','succeeded'), node('artifact:detail','image','舱房细节设计效果图','running'), node('artifact:page','showcase','在线展示页面','pending')], edges: [
    { from: 'decision:hero', to: 'artifact:hero', kind: 'reasoning', label: 'Design rationale' },
    { from: 'decision:hero', to: 'artifact:detail', kind: 'reasoning', label: 'Design rationale' },
    { from: 'artifact:hero', to: 'artifact:page', kind: 'dependency', label: 'file → hero' },
    { from: 'artifact:detail', to: 'artifact:page', kind: 'dependency', label: 'file → detail' },
  ] };
  const entry = 'virtual:overview-dag';
  const bundle = await build({ root, configFile: false, logLevel: 'silent', esbuild: { jsx: 'automatic' }, plugins: [{ name: 'overview-dag', resolveId: id => id === entry ? entry : undefined, load: id => id === entry ? `import React from 'react';import {createRoot} from 'react-dom/client';import {ProjectOverview} from ${JSON.stringify(component)};import {I18nProvider} from ${JSON.stringify(i18n)};import {layoutPlanningGraph} from ${JSON.stringify(layoutModule)};window.layoutGraph=layoutPlanningGraph;const root=createRoot(document.getElementById('root'));const base=${JSON.stringify(graph)};window.baseGraph=base;window.renderGraph=(graph=base,project='p')=>root.render(React.createElement(I18nProvider,null,React.createElement(ProjectOverview,{run:{id:project,title:'邮轮设计',status:'active',stages:{build:'active'},notes:[]},workflow:[{id:'design',kind:'milestone',status:'running',actor:'Designer',label:'Design planning',planningGraph:graph}],assets:[],files:[{id:'plan',path:'context/native/tasks/'+graph.taskId+'/plan.md',kind:'md',category:'context',title:'plan.md'}],running:true,onNavigate:(view,file)=>{window.navigation={view,file};}})));window.renderGraph();` : undefined }], build: { write: false, minify: false, rollupOptions: { input: entry } } });
  const js = bundle.output.find(item => item.type === 'chunk').code;
  const server = createServer((req, res) => {
    if (req.url === '/styles.css') { res.setHeader('Content-Type', 'text/css'); res.end(css); }
    else if (req.url === '/app.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(js); }
    else { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><div id="root" style="height:100vh"></div><script type="module" src="/app.js"></script>'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const { chromium } = await import('playwright-core'); const browser = await chromium.launch({ executablePath, headless: true }); t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 }, locale: 'en-US' }); page.setDefaultTimeout(7000);
  const pageErrors = []; page.on('pageerror', e => pageErrors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  const dag = page.locator('.planning-dag'); await dag.waitFor();
  assert.equal(await dag.locator('.planning-dag-node').count(), 4);
  assert.equal(await dag.locator('.planning-dag-edges > path').count(), 4);
  assert.equal(await dag.locator('.planning-dag-edges > path[stroke-dasharray]').count(), 2);
  assert.match(await dag.innerText(), /Frozen plan/); assert.match(await dag.innerText(), /Saved/);
  await dag.getByRole('button', { name: 'image: 空间主视觉', exact: true }).click();
  const detail = dag.getByRole('region', { name: 'Selected node' });
  await detail.waitFor(); assert.match(await detail.innerText(), /r1/); assert.match(await detail.innerText(), /Narrative decision/); assert.match(await detail.innerText(), /在线展示页面/);
  await dag.getByRole('button', { name: 'Open planning document' }).click();
  assert.deepEqual(await page.evaluate(() => ({ view: window.navigation.view, path: window.navigation.file.path })), { view: 'context', path: 'context/native/tasks/task/plan.md' });
  await dag.getByRole('button', { name: 'Zoom in' }).click();
  assert.match(await dag.locator('.planning-dag-stage').getAttribute('style'), /scale\(1.2\)/);
  await page.setViewportSize({ width: 375, height: 900 });
  const geometry = await dag.evaluate(element => { const scroll = element.querySelector('.planning-dag-scroll'); return { x: element.getBoundingClientRect().x, right: element.getBoundingClientRect().right, width: innerWidth, client: scroll.clientWidth, scroll: scroll.scrollWidth }; });
  assert.ok(geometry.right <= geometry.width + 1, JSON.stringify(geometry)); assert.ok(geometry.scroll > geometry.client);
  await dag.getByRole('button', { name: 'Reset view' }).click();
  assert.match(await dag.locator('.planning-dag-stage').getAttribute('style'), /scale\(1\)/);
  // Keyboard selection and project isolation use actual node controls and keyed graph instance.
  const first = dag.getByRole('button', { name: 'decision: Narrative decision', exact: true }); await first.focus(); await page.keyboard.press('Enter');
  assert.equal(await first.getAttribute('aria-pressed'), 'true');
  await page.evaluate(() => window.renderGraph({ ...window.baseGraph, revision: 3, nodes: window.baseGraph.nodes.map(n => n.id === 'artifact:detail' ? { ...n, status: 'succeeded' } : n) }));
  await page.waitForFunction(() => document.querySelectorAll('.planning-dag-node.state-succeeded').length === 2);
  await page.evaluate(() => window.renderGraph({ ...window.baseGraph, projectId: 'other-project', taskId: 'other-task' }, 'other-project'));
  await page.waitForFunction(() => document.querySelectorAll('.planning-dag-node.selected').length === 0);
  await page.evaluate(() => window.renderGraph(window.baseGraph, 'unrelated-project'));
  await page.waitForFunction(() => !document.querySelector('.planning-dag'));
  await page.evaluate(() => window.renderGraph());
  await dag.waitFor();
  // Layout is stable, topological, and rejects bad public graphs rather than drawing misleading edges.
  const checks = await page.evaluate(() => {
    const g = window.baseGraph, a = window.layoutGraph(g), b = window.layoutGraph({ ...g, nodes: [...g.nodes].reverse() });
    let cycle = false, dangling = false, duplicate = false;
    try { window.layoutGraph({ ...g, edges: [...g.edges, { from: 'artifact:page', to: 'decision:hero' }] }); } catch { cycle = true; }
    try { window.layoutGraph({ ...g, edges: [{ from: 'missing', to: 'artifact:page' }] }); } catch { dangling = true; }
    try { window.layoutGraph({ ...g, nodes: [...g.nodes, g.nodes[0]] }); } catch { duplicate = true; }
    return { cycle, dangling, duplicate, stable: JSON.stringify(a) === JSON.stringify(b), ordered: g.edges.every(e => a.nodes.find(n => n.id === e.from).x < a.nodes.find(n => n.id === e.to).x) };
  });
  assert.deepEqual(checks, { cycle: true, dangling: true, duplicate: true, stable: true, ordered: true });
  await page.evaluate(() => window.renderGraph({ ...window.baseGraph, revision: 0, nodes: [], edges: [], frozen: false, phase: 'planning' }));
  await page.getByText('The graph appears after Designer accepts its first plan.').waitFor();
  await page.evaluate(() => window.renderGraph({ ...window.baseGraph, edges: [{ from: 'missing', to: 'artifact:page' }] }));
  await dag.getByRole('alert').waitFor();
  await page.evaluate(() => { localStorage.setItem('dreamatic-ui-language', 'zh'); }); await page.reload();
  await page.getByRole('heading', { name: '设计规划 DAG' }).waitFor();
  await page.setViewportSize({ width: 1100, height: 900 });
  await page.screenshot({ path: '/tmp/dreamatic-overview-dag.png', fullPage: true });
  assert.deepEqual(pageErrors, []);
});
