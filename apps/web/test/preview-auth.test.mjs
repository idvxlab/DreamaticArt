import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,stat} from 'node:fs/promises';
import {chromium} from 'playwright-core';
const executable=process.env.DREAMATIC_HTML_BROWSER_EXECUTABLE||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const available=await stat(executable).then(()=>true).catch(()=>false);
test('static version preview carries session cookies for images but cannot execute scripts or call APIs',{skip:!available,timeout:20000},async()=>{
 const source=await readFile('apps/server/dist/index.js','utf8');const policy=source.match(/'Content-Security-Policy': "(sandbox allow-same-origin allow-popups[^"\n]+)"/)?.[1];assert.ok(policy);
 const browser=await chromium.launch({executablePath:executable,headless:true});try{
 const context=await browser.newContext();await context.addCookies([{name:'dreamatic_session',value:'mock-session-only',domain:'preview.test',path:'/',secure:true,httpOnly:true,sameSite:'Lax'}]);
 const page=await context.newPage();let images=0,writes=0;
 await page.route('**/*',async route=>{const url=new URL(route.request().url());
  if(url.pathname==='/'){await route.fulfill({contentType:'text/html',body:'<iframe sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" src="/api/runs/demo/versions/v/files/final/00-index.html"></iframe>'});return;}
  if(url.pathname.endsWith('.html')){await route.fulfill({headers:{'Content-Type':'text/html','Content-Security-Policy':policy},body:'<h1>Preview</h1><img src="../artifacts/design.png"><script>parent.compromised=true;fetch("/api/danger",{method:"POST"})</script>'});return;}
  if(url.pathname.endsWith('.png')){images++;const headers=await route.request().allHeaders();assert.equal(headers.cookie,'dreamatic_session=mock-session-only');await route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')});return;}
  writes++;await route.abort();
 });
 await page.goto('https://preview.test/');const frame=page.frames()[1];await frame.waitForFunction(()=>document.images[0]?.naturalWidth>0);assert.equal(images,1);assert.equal(writes,0);assert.equal(await page.evaluate(()=>window.compromised),undefined);assert.match(policy,/script-src 'none'/);assert.match(policy,/connect-src 'none'/);
 }finally{await browser.close();}
});
