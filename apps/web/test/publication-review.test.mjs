import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'vite';
import {chromium} from 'playwright-core';

test('publication review separates status, feedback and bounded history with secure preview links',{timeout:45000},async()=>{
 const component=fileURLToPath(new URL('../src/components/PublicationReview.tsx',import.meta.url));
 const i18n=fileURLToPath(new URL('../src/i18n.tsx',import.meta.url));const entry='virtual:publication-review';
 const bundle=await build({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,logLevel:'silent',esbuild:{jsx:'automatic'},plugins:[{name:'review-fixture',resolveId(id){if(id===entry)return entry},load(id){if(id===entry)return `import React from 'react';import{createRoot}from'react-dom/client';import{PublicationReview}from ${JSON.stringify(component)};import{I18nProvider}from ${JSON.stringify(i18n)};function Fixture(){const[review,setReview]=React.useState(window.review);window.setReview=setReview;const dialog=React.useRef();React.useEffect(()=>dialog.current.showModal(),[]);return React.createElement('dialog',{ref:dialog,className:'publish-dialog'},React.createElement('h2',null,'Dreamatic · Art'),React.createElement(PublicationReview,{review,projectId:'published-demo'}))}createRoot(document.getElementById('root')).render(React.createElement(I18nProvider,null,React.createElement(Fixture)));`}}],build:{write:false,rollupOptions:{input:entry}}});
 const js=bundle.output.find(o=>o.type==='chunk').code,css=await readFile(new URL('../src/styles.css',import.meta.url),'utf8');
 const browser=await chromium.launch({executablePath:process.env.DREAMATIC_HTML_BROWSER_EXECUTABLE||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
 try{for(const lang of ['zh','en']){
  const context=await browser.newContext({viewport:{width:1100,height:900}}),review={status:'returned',publicState:'published',reason:lang==='zh'?'不符合高科技内涵。':'Please develop the technology concept further.',submissions:[{id:'candidate',state:'returned',created:'2026-12-11T05:50:11Z',reason:lang==='zh'?'不符合高科技内涵。':'Please develop the technology concept further.',entry:'artifacts/preview.html'}]};
  await context.addInitScript(({lang,review})=>{localStorage.setItem('dreamatic-ui-language',lang);window.review=review},{lang,review});
  await context.route('**/*',route=>{const p=new URL(route.request().url()).pathname;return route.fulfill({contentType:p==='/bundle.js'?'text/javascript':p==='/style.css'?'text/css':'text/html',body:p==='/bundle.js'?js:p==='/style.css'?css:'<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><div id="root"></div><script type="module" src="/bundle.js"></script></html>'})});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('https://review.test/');const panel=page.locator('.publication-review');await panel.waitFor();
  assert.equal(await panel.locator('.publication-review-badge').innerText(),lang==='zh'?'已退回':'Returned');
  const summary=panel.locator('summary');await summary.focus();await page.keyboard.press('Enter');assert.equal(await panel.locator('details').evaluate(el=>el.open),true);
  const preview=panel.getByRole('link');assert.match(await preview.getAttribute('href'),/^\/api\/gallery\/submissions\/published-demo\/submissions\/candidate\/files\/artifacts\/preview.html$/);assert.equal(await preview.getAttribute('target'),'_blank');assert.match(await preview.getAttribute('rel'),/noopener/);
  for(const width of [1100,390]){await page.setViewportSize({width,height:900});await page.screenshot({path:`/private/tmp/publication-review-${lang}-${width}.png`,animations:'disabled'});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.equal(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true)}
  const many={...review,publicState:'returned',submissions:Array.from({length:16},(_,i)=>({...review.submissions[0],id:'removed-'+i,entry:'',reason:review.reason.repeat(8)}))};await page.evaluate(r=>window.setReview(r),many);await page.getByText(lang==='zh'?'官网发布文件已清理，Art 原项目保留。修改后可重新提交审核。':'Hosted publication files have been removed. Your original Art project is retained and can be revised for resubmission.',{exact:true}).waitFor();assert.equal(await panel.getByRole('link').count(),0);
  const history=panel.locator('.publication-review-timeline');assert.ok(await history.evaluate(el=>el.scrollHeight>el.clientHeight));await history.locator('li').last().scrollIntoViewIfNeeded();assert.ok(await history.evaluate(el=>el.scrollTop)>0);
  await page.evaluate(r=>window.setReview(r),{status:'approved',publicState:'delete_failed',cleanupTarget:'returned',submissions:[]});await page.getByText(lang==='zh'?'清理未完成':'Removal incomplete',{exact:true}).waitFor();assert.equal(await panel.locator('.publication-review-badge').getAttribute('data-state'),'delete_failed');assert.deepEqual(errors,[]);await context.close();
 }}finally{await browser.close()}
});
