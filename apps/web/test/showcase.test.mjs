import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'vite';
import { browserExecutable } from '../../../scripts/browser-executable.mjs';

// Render the extracted React Showcase in a browser; API responses represent committed deliveries.
test('Preview opens the designed HTML with working interactions, retries failures and preserves Gallery routing', {timeout:60_000}, async (t) => {
  const executablePath = await browserExecutable();
  if (!executablePath) { t.skip('Chromium unavailable'); return; }
  const canvasPath = fileURLToPath(new URL('../src/components/Showcase.tsx', import.meta.url));
  const root = fileURLToPath(new URL('..', import.meta.url));
  const entry = 'virtual:showcase-test';
  const bundle = await build({ root, configFile: false, logLevel: 'silent', esbuild: { jsx: 'automatic' },
    plugins: [{ name: 'showcase-fixture', resolveId(id) { if (id === entry) return entry; }, load(id) {
      if (id !== entry) return;
      return `import React from 'react'; import {createRoot} from 'react-dom/client'; import {Showcase} from ${JSON.stringify(canvasPath)};import {setCloudAccount} from ${JSON.stringify(fileURLToPath(new URL('../src/cloud-client.ts',import.meta.url)))};window.enableCloud=()=>setCloudAccount(undefined,true);
function Fixture(){
 const [run,setRun]=React.useState(window.initialRun),[open,setOpen]=React.useState(false),[revision,setRevision]=React.useState(0);
 window.setRun=setRun;
 React.useEffect(()=>setOpen(false),[run.id,run.presentation?.entry,run.presentation?.mode,run.stages.build]);
 const available=run.presentation?.mode==='html'?run.stages.build==='completed':Boolean(run.showcasePath);
 return React.createElement(React.Fragment,null,React.createElement('nav',{className:'canvas-view-switch'},React.createElement('button',{onClick:()=>setOpen(false)},'Canvas'),React.createElement('button',{disabled:!available,onClick:()=>{setOpen(true);setRevision(n=>n+1)}},'Preview')),open&&React.createElement(Showcase,{key:revision,run,finalVersionId:null}));
}
createRoot(document.getElementById('root')).render(React.createElement(Fixture));`;
    } }], build: { write: false, rollupOptions: { input: entry }, minify: false } });
  const js = bundle.output.find((item) => item.type === 'chunk').code;
  const baseRun = { id: 'ux', title: 'Academic homepage', status: 'complete', stages: { build: 'completed' }, notes: [], documents: [], activity: [], agentSessions: [], assetCount: 0 };
  const ux = { ...baseRun, modelUsage: {schemaVersion:1, reasoning:[{model:'reason-fixture',provider:'test'}],generation:[{model:'image-fixture',provider:'test'}]}, presentation: { mode: 'html', entry: 'artifacts/academic/index.html' }, showcasePath: 'runs/ux/final/artifacts/academic/index.html' };
  let calls = 0, failNext = false, exportCalls = 0, publishCalls = 0, cloudAuthor=false,profileUnavailable=false;
  const entries = [];
  let publishProgress, releasePublish, holdPublish = false,modifiedSnapshot=false;
  const receipt = {projectId:'published-ui',previewUrl:'https://www.dreamatic.art/gallery-assets/published-ui/artifacts/index.html',galleryUrl:'https://www.dreamatic.art/#gallery'};
  const server = createServer(async (req, res) => {
    if (req.url === '/bundle.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(js); return; }
    if(req.url==='/api/cloud/me'){res.setHeader('Content-Type','application/json');res.statusCode=profileUnavailable?503:200;res.end(JSON.stringify(profileUnavailable?{code:'AUTH_UNAVAILABLE'}:{user:{id:'alice',name:'Authenticated Alice',email:'private@example.com',website:'https://artist.example/',avatarUrl:null}}));return;}
    if (req.url.endsWith('/canvas')) { res.setHeader('Content-Type', 'application/json'); res.end('null'); return; }
    if (req.url === '/api/config') { res.setHeader('Content-Type','application/json'); res.end(JSON.stringify({values:{DREAMATIC_SITE_URL:'https://www.dreamatic.art/'}})); return; }
    if (req.url.endsWith('/publish')) {
      res.setHeader('Content-Type','application/json');
      if(req.method==='GET'){res.end(JSON.stringify({site:'https://www.dreamatic.art',published:publishCalls>0&&!modifiedSnapshot,mayExist:publishCalls>0,inProgress:Boolean(publishProgress),creator:publishCalls?{name:'Test creator',affiliation:'',website:''}:undefined,receipt:publishCalls?receipt:undefined,...(publishProgress?{progress:publishProgress}:{})}));return;}
      publishCalls++;modifiedSnapshot=false;let body='';for await(const chunk of req)body+=chunk;const input=JSON.parse(body);assert.equal(input.confirmed,true);assert.equal(input.creator.name,cloudAuthor?'Authenticated Alice':'Test creator');if(cloudAuthor){assert.equal(input.creator.website,'https://artist.example/');assert.equal(JSON.stringify(input).includes('private@example.com'),false);}assert.equal(input.overwriteConfirmed,publishCalls>1);
      if(holdPublish){publishProgress={phase:'uploading',uploadedBytes:50,totalBytes:100};await new Promise(resolve=>{releasePublish=resolve});}
      publishProgress=undefined;res.end(JSON.stringify(receipt));return;
    }
    if (req.url.endsWith('/preview')) {
      calls++; let body = ''; for await (const chunk of req) body += chunk;
      entries.push(JSON.parse(body).entry);
      res.setHeader('Content-Type', 'application/json');
      if (failNext) { failNext = false; res.statusCode = 503; res.end(JSON.stringify({ error: 'Preview temporarily unavailable' })); return; }
      const origin = `http://127.0.0.1:${server.address().port}`;
      res.end(JSON.stringify({ url: origin + '/designed/index.html', entries: [{ path: ux.presentation.entry, url: origin + '/designed/index.html' }] })); return;
    }
    if (req.url.endsWith('/export')) {
      exportCalls++;
      res.setHeader('Content-Type', 'application/zip'); res.end(Buffer.from('UEsDBBQAAAAIAK69RV2HWYxAHwAAAB8AAAASAAAAcHJvamVjdC9pbmRleC5odG1ss1FMyU8uqSxIVcgoyc2xs8kwtAsoSi3LTC230QeyAVBLAQIUAxQAAAAIAK69RV2HWYxAHwAAAB8AAAASAAAAAAAAAAAAAACAAQAAAABwcm9qZWN0L2luZGV4Lmh0bWxQSwUGAAAAAAEAAQBAAAAATwAAAAAA','base64')); return;
    }
    if (req.url === '/designed/index.html') { res.setHeader('Content-Type', 'text/html'); res.end('<html><head><link rel="stylesheet" href="style.css"></head><body><h1>Designed academic homepage</h1><button id="language">English</button><p id="greeting">你好</p><script src="app.js"></script></body></html>'); return; }
    if (req.url === '/designed/style.css') { res.setHeader('Content-Type', 'text/css'); res.end('h1{color:rgb(10,20,30)}'); return; }
    if (req.url === '/designed/app.js') { res.setHeader('Content-Type', 'text/javascript'); res.end('document.querySelector("#language").onclick=()=>document.querySelector("#greeting").textContent="Hello"'); return; }
    if (req.url.startsWith('/assets/')) { res.setHeader('Content-Type', 'text/html'); res.end('<html><h1>Design Gallery</h1></html>'); return; }
    res.setHeader('Content-Type', 'text/html'); res.end(`<html><body><div id="root"></div><script>window.initialRun=${JSON.stringify(ux)}</script><script type="module" src="/bundle.js"></script></body></html>`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    const { chromium } = await import('playwright-core');
    browser = await chromium.launch({ executablePath, headless: true });
    const page = await browser.newPage();
    await page.context().grantPermissions(['clipboard-read','clipboard-write']);
    await page.context().route('https://www.dreamatic.art/**', route=>route.fulfill({contentType:'text/html',body:'<h1>Published project</h1>'}));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    const showcase = page.getByRole('button', { name: 'Preview', exact: true });
    await showcase.waitFor(); assert.equal(calls, 0); // Fetch on click, using declared entry.
    await showcase.click();
    const frame = page.frameLocator('iframe');
    await frame.getByRole('heading', { name: 'Designed academic homepage' }).waitFor();
    assert.equal(await page.locator('.preview-brand-credit').textContent(), 'Design by Dreamatic·Art');
    assert.doesNotMatch(await page.locator('.showcase-view').textContent(), /reason-fixture|image-fixture|Reasoning models|Generation models/);
    assert.deepEqual(entries, [ux.presentation.entry]);
    assert.equal(await frame.locator('h1').evaluate((node) => getComputedStyle(node).color), 'rgb(10, 20, 30)');
    await frame.locator('#language').click(); assert.equal(await frame.locator('#greeting').textContent(), 'Hello');
    assert.equal(await page.locator('iframe').getAttribute('sandbox'), 'allow-scripts allow-downloads');
    assert.equal(await page.getByRole('combobox', { name: 'Prototype viewport' }).count(), 0);
    for(const name of ['Open','Export']) assert.equal(await page.getByRole(name==='Open'?'link':'button',{name,exact:true}).count(),1);assert.equal(await page.getByRole('button',{name:'Portfolio PDF',exact:true}).count(),0);
    assert.equal(exportCalls,0);
    assert.equal(await page.getByRole('button',{name:'Publish',exact:true}).isDisabled(),true);
    await page.getByText('HTML UX/UI projects cannot currently be published to the official Gallery',{exact:true}).waitFor();
    assert.equal(publishCalls,0);
    await page.evaluate(run=>window.setRun(run),{...ux,hasImageDeliverables:true});
    await page.waitForFunction(()=>!Array.from(document.querySelectorAll('.preview-actions button')).find(button=>button.textContent.trim()==='Publish').disabled);
    assert.equal(await page.getByRole('button',{name:'Publish',exact:true}).isEnabled(),true);
    await page.evaluate(run=>window.setRun(run),{...ux,presentation:{mode:'gallery',entry:'artifacts/00-gallery.html'}});
    await page.getByRole('button',{name:'Preview',exact:true}).click();
    assert.equal(await page.getByRole('button',{name:'Share',exact:true}).isDisabled(),true);
    await page.getByRole('button', {name:'Publish',exact:true}).click();
    const publishDialog = page.getByRole('dialog', {name:'Publish to DreamaticSite'});
    await publishDialog.waitFor(); assert.equal(publishCalls,0);
    assert.equal(await publishDialog.locator(".language-toggle").count(),0);
    assert.equal(await publishDialog.getByRole('button',{name:'Submit for review'}).isDisabled(),true);
    await publishDialog.getByLabel('Name',{exact:true}).fill('Test creator');
    await publishDialog.getByRole('checkbox').check();
    await publishDialog.getByRole('button',{name:'Submit for review'}).click();
    await publishDialog.getByRole('link',{name:'Open published design'}).waitFor();assert.equal(publishCalls,1);
    await publishDialog.getByRole('button',{name:'Done'}).click();
    await page.waitForFunction(()=>!document.querySelector('.preview-actions button:last-child').disabled);
    const sharedPage=page.context().waitForEvent("page");
    await page.getByRole('button',{name:'Share',exact:true}).click();
    const copiedNotice=page.getByText('Published project link copied',{exact:true});
    await copiedNotice.waitFor();
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),receipt.previewUrl);
    await copiedNotice.waitFor({state:'detached',timeout:6000});
    const opened=await sharedPage;await opened.waitForLoadState();assert.equal(opened.url(),receipt.previewUrl);await opened.close();
    await page.getByRole('button',{name:'Canvas',exact:true}).click();
    await page.getByRole('button',{name:'Preview',exact:true}).click();
    await page.waitForFunction(()=>!document.querySelector('.preview-actions button:last-child').disabled);
    assert.equal(await page.getByRole('button',{name:'Publish',exact:true}).isDisabled(),true);
    // Simulate a changed snapshot becoming eligible for replacement.
    modifiedSnapshot=true;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await page.waitForFunction(()=>!document.querySelector('.preview-actions button:first-child').disabled);
    holdPublish=true;await page.getByRole('button',{name:'Publish',exact:true}).click();
    await publishDialog.getByText('Updates replace public work only after approval.',{exact:false}).waitFor();
    assert.equal(await publishDialog.getByRole('button',{name:'Submit update for review'}).isDisabled(),true);
    assert.equal(await publishDialog.getByLabel('Name',{exact:true}).inputValue(),'Test creator');
    await publishDialog.getByRole('checkbox').check();await publishDialog.getByRole('button',{name:'Submit update for review'}).click();
    await publishDialog.getByText('Uploading project… 50%',{exact:true}).waitFor();
    assert.equal(await publishDialog.getByRole('button',{name:'Publishing…',exact:true}).isDisabled(),true);assert.equal(await publishDialog.getByRole('button',{name:'Cancel',exact:true}).isDisabled(),true);assert.equal(await publishDialog.getByLabel('Name',{exact:true}).isDisabled(),true);
    await page.keyboard.press('Escape');assert.equal(await publishDialog.isVisible(),true);
    await publishDialog.locator('form').evaluate(form=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));assert.equal(publishCalls,2);
    publishProgress={phase:'deploying',uploadedBytes:100,totalBytes:100};await publishDialog.getByText('Upload complete. Waiting for website deployment…',{exact:true}).waitFor();releasePublish();
    await publishDialog.getByRole('link',{name:'Open published design'}).waitFor();await publishDialog.getByRole('button',{name:'Done'}).click();

    await page.evaluate(run=>window.setRun(run),ux);
    await page.getByRole('button',{name:'Preview',exact:true}).click();
    assert.equal(exportCalls,0);
    failNext = true; await showcase.click();
    await page.getByRole('alert').waitFor();
    await page.getByRole('button', { name: 'Retry preview' }).click();
    await frame.getByRole('heading', { name: 'Designed academic homepage' }).waitFor();
    assert.equal(calls, 5);
    await page.evaluate((run) => window.setRun(run), { ...ux, id: 'pending', stages: { build: 'in_progress' } });
    await page.waitForFunction(() => document.querySelector('.canvas-view-switch button:last-child').disabled);
    await page.evaluate((run) => window.setRun(run), { ...baseRun, id: 'poster', showcasePath: 'runs/poster/artifacts/00-gallery.html', presentation: { mode: 'gallery', entry: 'artifacts/00-gallery.html' } });
    await page.waitForFunction(() => !document.querySelector('.canvas-view-switch button:last-child').disabled);
    await showcase.click();
    await frame.getByRole('heading', { name: 'Design Gallery' }).waitFor();
    assert.match(await page.locator('iframe').getAttribute('src'), /00-gallery.html$/);
    for(const name of ['Open','Export','Portfolio PDF']) assert.equal(await page.getByRole(name==='Open'?'link':'button',{name,exact:true}).count(),1);
    assert.equal(exportCalls,0);
    assert.equal(calls, 5); // Gallery never requests an HTML preview.
    cloudAuthor=true;profileUnavailable=true;publishCalls=0;holdPublish=false;
    await page.evaluate(run=>{window.enableCloud();window.setRun(run)},{...baseRun,id:'cloud-project',hasImageDeliverables:true,showcasePath:'runs/cloud-project/artifacts/00-gallery.html',presentation:{mode:'gallery',entry:'artifacts/00-gallery.html'}});
    await showcase.click();await page.getByRole('button',{name:'Publish',exact:true}).click();
    const cloudDialog=page.getByRole('dialog',{name:'Submit to Gallery review'});await cloudDialog.getByRole('alert').waitFor();assert.equal(await cloudDialog.getByRole('button',{name:'Submit for review',exact:true}).isDisabled(),true);
    profileUnavailable=false;await cloudDialog.getByRole('button',{name:'Retry',exact:true}).click();await cloudDialog.getByText('Authenticated Alice',{exact:true}).waitFor();await cloudDialog.getByText('private@example.com',{exact:true}).waitFor();assert.equal(await cloudDialog.getByRole('textbox').count(),0);assert.equal(await cloudDialog.getByText('Creator · optional',{exact:true}).count(),0);
    await cloudDialog.getByRole('checkbox').check();await cloudDialog.getByRole('button',{name:'Submit for review',exact:true}).click();await cloudDialog.getByRole('link',{name:'Open published design'}).waitFor();assert.equal(publishCalls,1);

  } finally {
    await browser?.close(); server.closeAllConnections(); await new Promise((resolve) => server.close(resolve));
  }
});
