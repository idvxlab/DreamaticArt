import test from 'node:test';import {chromium} from 'playwright-core';import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';
test('busy-project modal prioritizes task state and preserves rejected instructions in both languages',{timeout:45000},async()=>{
const browser=await chromium.launch({executablePath:process.env.DREAMATIC_HTML_BROWSER_EXECUTABLE||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const now=new Date().toISOString();const draft={id:'draft',title:'Draft Project',sessionId:'sdraft',status:'draft',createdAt:now,updatedAt:now,stages:{},assetCount:0,documents:[],notes:[],activity:[],agentSessions:[]};const busy={...draft,id:'busy',title:'Running Project',sessionId:'sbusy',status:'active'};
const results=[];
try{for(const language of ['zh','en']){const context=await browser.newContext();await context.addInitScript(lang=>{localStorage.setItem('dreamatic-ui-language',lang)},language);let creates=0,messages=0;const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.stack||e.message));
await context.route('**/*',async route=>{const req=route.request(),u=new URL(req.url()),p=u.pathname;let data={},status=200;
if(p.startsWith('/api/')){if(p==='/api/cloud/mode')data={cloud:true};else if(p==='/api/cloud/me')data={user:{id:'alice',name:'Alice',email:'alice@example.invalid'},account:{quota_limit:1,quota_used:0,quota_reserved:1,quota_available:0,admin:0,paused:0}};
else if(p==='/api/health')data={ok:true};else if(p==='/api/sessions'&&req.method()==='POST'){creates++;status=409;data={code:'PROJECT_IN_PROGRESS',blockingOperation:{projectId:'busy',state:'running'}};}
else if(p.endsWith('/messages')&&req.method()==='POST'){messages++;status=429;data={code:'USER_BUSY',blockingOperation:{projectId:'busy',state:'running'}};}
else if(p==='/api/sessions')data=[{id:'sdraft',projectId:'draft',title:'Draft Project',createdAt:now,running:false,messages:[]},{id:'sbusy',projectId:'busy',title:'Running Project',createdAt:now,running:true,messages:[]}];
else if(p==='/api/runs')data=[draft,busy];else if(p==='/api/runs/draft')data=draft;else if(p==='/api/runs/busy')data=busy;else if(p.endsWith('/final-solution'))data={versionId:null};else if(p.endsWith('/workflow/stream'))return route.fulfill({status:200,contentType:'text/event-stream',body:'data: '+JSON.stringify({type:'snapshot',workflow:[]})+'\n\n'});else data=[];
return route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});}
if(p.startsWith('/art/')){const rel=p==='/art/'?'index.html':p.slice(5);try{const b=await fs.readFile(path.join(path.resolve('apps/web/dist'),rel));return route.fulfill({body:b,contentType:rel.endsWith('.js')?'text/javascript':rel.endsWith('.css')?'text/css':rel.endsWith('.svg')?'image/svg+xml':'text/html'});}catch{}}
return route.abort();});
await page.goto('https://studio.example/art/');await page.locator('.new-project').waitFor();await page.locator('.new-project').click();const dialog=page.locator('dialog[open]');await dialog.waitFor();assert.match(await dialog.innerText(),/Running Project/);assert.equal(creates,1);assert.equal(await page.locator('.cloud-quota-dialog[open]').count(),1);await dialog.locator('button').first().click();
const input=page.locator('textarea').first();await input.fill('Keep this requirement');await input.press('Enter');await dialog.waitFor({timeout:3000});assert.equal(messages,1);assert.equal(await input.inputValue(),'Keep this requirement');
await dialog.locator('footer button').last().click();await page.waitForTimeout(150);assert.equal(await page.locator('dialog[open]').count(),0);assert.equal(errors.length,0,errors.join('\n'));results.push({language,blockedCreation:creates,preservedInput:true,returnAction:true});await context.close();}
assert.equal(results.length,2);}finally{await browser.close();}

});
