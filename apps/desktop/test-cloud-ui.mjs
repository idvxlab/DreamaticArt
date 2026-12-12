import { _electron } from 'playwright-core';
import { createServer } from 'node:http';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const root = fileURLToPath(new URL('../..', import.meta.url));
const dataDir = await mkdtemp(join(tmpdir(), 'dreamatic-cloud-ui-'));
let authenticated = false, mode = true, incompatible = false;
const account = { id:'fixture-user',role:'user',role_revision:1,permissions:[],admin:0,paused:0,quota_limit:3,quota_used:0,quota_reserved:0,quota_available:3 };
const identity = { user:{id:'fixture-user',name:'Studio Test',email:'test@example.test',emailVerified:true},account };
const server = createServer(async (req,res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  const json = (body,status=200) => {res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(body));};
  if (path==='/api/cloud/mode') return json({cloud:mode, desktop:{minProtocol:incompatible?2:1,maxProtocol:2}});
  if (path==='/api/auth/login') {authenticated=true;res.setHeader('Set-Cookie','fixture_session=yes; Max-Age=86400; HttpOnly; SameSite=Strict; Path=/');return json(identity);}
  if (path==='/api/auth/logout') {authenticated=false;return json({ok:true});}
  if (path==='/api/cloud/me') return authenticated && req.headers.cookie?.includes('fixture_session=yes')?json(identity):json({code:'UNAUTHENTICATED'},401);
  if (path==='/api/health') return json({ok:true,runCount:0,workspaceDir:'',profile:'cloud'});
  if (path.startsWith('/api/')) return json([]);
  if (path.startsWith('/cloud-preview/')) {res.writeHead(200,{'Content-Type':'text/html'});return res.end('<h1>Preview</h1>');}
  try {
    const relative = path==='/art/'?'index.html':path.replace(/^\/art\//,'').replace(/^\//,'');
    const file = resolve(root,'apps/web/dist',relative);
    if (!file.startsWith(resolve(root,'apps/web/dist')+'/')) throw Error();
    const body=await readFile(file); res.writeHead(200,{'Content-Type':({'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'})[extname(file)]||'application/octet-stream'});res.end(body);
  } catch {res.writeHead(404);res.end();}
});
await new Promise((r,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',r);});
const origin = `http://127.0.0.1:${server.address().port}`;
let application;
try {
  const executablePath = process.platform==='darwin'?join(root,'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'):process.platform==='win32'?join(root,'node_modules/electron/dist/electron.exe'):join(root,'node_modules/electron/dist/electron');
  application=await _electron.launch({executablePath,args:[join(root,'apps/desktop')],env:{...process.env,DREAMATIC_CLOUD_ORIGIN:origin,DREAMATIC_DESKTOP_TEST_DATA:dataDir}});
  let page=await application.firstWindow();
  await page.waitForURL(`${origin}/art/`);
  await page.locator('#studio-email').waitFor();
  assert.equal(await page.evaluate(()=>typeof window.require),'undefined');
  assert.equal(await page.evaluate(()=>window.dreamaticCloudDesktop.protocol),1);
  await page.locator('#studio-email').fill('test@example.test'); await page.locator('#studio-password').fill('fixture-password');
  await page.locator('.studio-signin-submit').click(); await page.locator('.desktop-status').waitFor();
  await page.screenshot({path:'/tmp/dreamatic-cloud-desktop.png'});
  await page.locator('.desktop-sidebar-resize').focus(); await page.keyboard.press('ArrowRight'); assert.equal(await page.locator('.desktop-sidebar-resize').getAttribute('aria-valuenow'),'260');
  await application.close();
  application=await _electron.launch({executablePath,args:[join(root,'apps/desktop')],env:{...process.env,DREAMATIC_CLOUD_ORIGIN:origin,DREAMATIC_DESKTOP_TEST_DATA:dataDir}});
  page=await application.firstWindow();await page.locator('.desktop-status').waitFor();
  assert.equal(await page.locator('.desktop-sidebar-resize').getAttribute('aria-valuenow'),'260');
  // A same-origin generated preview never receives the native bridge.
  const popupPromise=application.waitForEvent('window');
  await page.evaluate(url=>window.open(url),`${origin}/cloud-preview/${'a'.repeat(48)}/artifacts/index.html`);
  const popup=await popupPromise;await popup.waitForLoadState();
  assert.equal(await popup.evaluate(()=>typeof window.dreamaticCloudDesktop),'undefined');await popup.close();
  // Expiry removes the private workbench and tears down its subscriptions.
  authenticated=false; await page.evaluate(()=>window.dispatchEvent(new Event('cloud-session-expired')));
  await page.locator('#studio-email').waitFor();assert.equal(await page.locator('.cloud-workbench').count(),0);
  await page.locator('#studio-email').fill('test@example.test');await page.locator('#studio-password').fill('fixture-password');await page.locator('.studio-signin-submit').click();await page.locator('.desktop-status').waitFor();
  await page.evaluate(async()=>{await fetch('/api/auth/logout',{method:'POST'});await window.dreamaticCloudDesktop.clearSession();location.reload();});
  await page.locator('#studio-email').waitFor();
  assert.equal(await application.evaluate(async({session})=>(await session.fromPartition('persist:dreamatic-cloud-v1').cookies.get({name:'fixture_session'})).length),0);
  incompatible=true; await application.evaluate(({Menu})=>Menu.getApplicationMenu().items[0].submenu.items.find(i=>i.label.startsWith('Reconnect')).click());
  await page.waitForURL(url=>url.protocol==='file:' && url.hash==='#upgrade');
  assert.equal(await page.locator('body[data-state=upgrade]').isVisible(),true);
  incompatible=false; mode=false; await application.evaluate(({Menu})=>Menu.getApplicationMenu().items[0].submenu.items.find(i=>i.label.startsWith('Reconnect')).click());
  await page.waitForURL(url=>url.protocol==='file:' && url.hash==='#error');
  assert.equal(await page.evaluate(()=>typeof window.dreamaticCloudDesktop),'undefined');
  console.log('CLOUD_DESKTOP_UI_OK: login, expiry, logout cleanup, preview isolation, fail-closed mode');
} finally {await application?.close();await new Promise(r=>server.close(r));await rm(dataDir,{recursive:true,force:true});}
