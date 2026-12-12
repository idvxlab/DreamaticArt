import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from 'playwright-core';

test('administration loading is centered, accessible and motion-aware until its bundle is ready', {timeout:45000}, async()=>{
 const browser=await chromium.launch({executablePath:process.env.DREAMATIC_HTML_BROWSER_EXECUTABLE||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
 try {for(const language of ['zh','en']){
  const context=await browser.newContext({viewport:{width:1440,height:1000}});
  await context.addInitScript(lang=>localStorage.setItem('dreamatic-ui-language',lang),language);
  let release;const gate=new Promise(resolve=>release=resolve);
  await context.route('**/*',async route=>{
   const pathname=new URL(route.request().url()).pathname;
   if(pathname.startsWith('/api/')){
    const data=pathname==='/api/cloud/mode'?{cloud:true}:pathname==='/api/cloud/me'?{user:{id:'admin',name:'Admin',email:'admin@example.invalid'},account:{admin:1,role:'admin',role_revision:1,permissions:['gallery.manage','users.manage','operations.resolve','audit.read'],quota_limit:3,quota_used:0,quota_reserved:0,quota_available:3}}:pathname==='/api/admin/gallery'?{projects:[],total:0}:pathname==='/api/config'?{modules:[],fields:[],values:{},secretConfigured:{}}:[];
    return route.fulfill({contentType:'application/json',body:JSON.stringify(data)});
   }
   if(pathname.startsWith('/art/')){
    const relative=pathname==='/art/admin'?'index.html':pathname.slice(5);
    if(/AdminConsole-.*\.js$/.test(relative))await gate;
    try{return route.fulfill({body:await readFile(path.join(path.resolve('apps/web/dist'),relative)),contentType:relative.endsWith('.js')?'text/javascript':relative.endsWith('.css')?'text/css':relative.endsWith('.svg')?'image/svg+xml':'text/html'})}catch{}
   }
   return route.abort();
  });
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  try{
   await page.goto('https://studio.example/art/admin',{waitUntil:'domcontentloaded'});
   const screen=page.locator('.admin-loading-screen'),content=page.locator('.admin-loading-content');await screen.waitFor();
   assert.equal(await screen.getAttribute('aria-busy'),'true');assert.equal(await content.getAttribute('role'),'status');
   for(const width of [1440,390]){
    await page.setViewportSize({width,height:1000});await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));assert.equal(await page.locator('.cloud-toolbar').count(),1);
    const outer=await screen.boundingBox(),inner=await content.boundingBox();
    assert.ok(Math.abs(inner.x+inner.width/2-(outer.x+outer.width/2))<2,'Horizontal center');
    assert.ok(Math.abs(inner.y+inner.height/2-(outer.y+outer.height/2))<2,'Vertical center');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.equal(await page.locator('.admin-loading-ring').evaluate(el=>getComputedStyle(el).animationName),'admin-loading-orbit');
    await page.screenshot({path:`/private/tmp/admin-loading-${language}-${width}.png`,animations:'disabled'});
   }
   await page.emulateMedia({reducedMotion:'reduce'});assert.equal(await page.locator('.admin-loading-ring').evaluate(el=>getComputedStyle(el).animationName),'none');
   release();await screen.waitFor({state:'detached'});await page.locator('.cloud-admin').waitFor();assert.deepEqual(errors,[]);
  }finally{release();await context.close()}
 }}finally{await browser.close()}
});
