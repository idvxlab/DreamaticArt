import {_electron} from 'playwright-core';
import {createServer} from 'node:http';
import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {fileURLToPath} from 'node:url';import assert from 'node:assert/strict';
const root=fileURLToPath(new URL('../..',import.meta.url));const data=await mkdtemp(join(tmpdir(),'dreamatic-ready-'));
let releaseScript, fail=false, immediate=false;
const server=createServer((req,res)=>{
 if(req.url==='/api/cloud/mode'){res.setHeader('Content-Type','application/json');return res.end('{"cloud":true}');}
 if(req.url==='/boot.js'){
  releaseScript=()=>{res.setHeader('Content-Type','text/javascript');res.end(fail?'throw new Error("simulated module failure")':`document.getElementById('root').innerHTML='<section class="studio-signin"><h1>Sign in</h1><input type="password"></section>'`);};
  if(immediate)releaseScript();return;
 }
 res.setHeader('Content-Type','text/html');res.end('<!doctype html><div id="root"></div><script src="/boot.js"></script>');
});await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
let app;
try{
 const executablePath=process.platform==='darwin'?join(root,'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'):join(root,'node_modules/electron/dist/electron.exe');
 app=await _electron.launch({executablePath,args:[join(root,'apps/desktop')],env:{...process.env,DREAMATIC_CLOUD_ORIGIN:`http://127.0.0.1:${server.address().port}`,DREAMATIC_DESKTOP_TEST_DATA:data,DREAMATIC_DESKTOP_READY_TIMEOUT:'2500'}});
 const page=await app.firstWindow();await page.waitForURL(url=>url.pathname==='/art/',{waitUntil:'commit'});
 await page.waitForTimeout(250);
 assert.equal(await page.locator('#root').innerHTML(),'');
 assert.equal(await app.evaluate(({BrowserWindow})=>!!BrowserWindow.getAllWindows()[0].startupView),true,'local branded view must cover the empty remote root');
 while(!releaseScript)await new Promise(resolve=>setTimeout(resolve,10));releaseScript();
 await page.getByRole('heading',{name:'Sign in'}).waitFor();
 await page.waitForTimeout(100);assert.equal(await app.evaluate(({BrowserWindow})=>!!BrowserWindow.getAllWindows()[0].startupView),false);
 fail=true;immediate=true;
 await app.evaluate(({Menu})=>Menu.getApplicationMenu().items[0].submenu.items.find(i=>i.label.startsWith('Reconnect')).click());
 await page.waitForURL(url=>url.protocol==='file:'&&url.hash==='#error');await page.locator('#retry').waitFor();
 assert.equal(await app.evaluate(({BrowserWindow})=>!!BrowserWindow.getAllWindows()[0].startupView),false);
 fail=false;await page.locator('#retry').click();await page.getByRole('heading',{name:'Sign in'}).waitFor();
 console.log('RENDER_READY_UI_OK: covers slow blank document, reveals rendered login, recovers from HTTP-200 script failure, retry succeeds');
}finally{await app?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(data,{recursive:true,force:true});}
