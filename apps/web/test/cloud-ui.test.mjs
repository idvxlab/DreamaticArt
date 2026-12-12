import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium} from 'playwright-core';
import {CONFIG_FIELDS,CONFIG_MODULES} from '../../server/dist/config-store.js';
const executable=process.env.DREAMATIC_HTML_BROWSER_EXECUTABLE||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const available=await stat(executable).then(()=>true).catch(()=>false);
test('admin settings tabs preserve drafts, collapse advanced options and save write-only keys',{skip:!available,timeout:45000},async t=>{
 const root=resolve('apps/web/dist'),server=createServer(async(req,res)=>{try{let path=new URL(req.url,'http://localhost').pathname.replace(/^\/art\//,'/');const file=resolve(root,path==='/'?'index.html':'.'+path);if(!file.startsWith(root+'/'))throw new Error();const bytes=await readFile(file);res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml'})[extname(file)]||'application/octet-stream');res.end(bytes);}catch{res.writeHead(404);res.end();}});
 await new Promise(done=>server.listen(0,'127.0.0.1',done));const browser=await chromium.launch({executablePath:executable,headless:true});t.after(async()=>{await browser.close();server.closeAllConnections();server.close();});
 const page=await browser.newPage({viewport:{width:1440,height:900},locale:'en-US'}),errors=[];page.setDefaultTimeout(5000);page.on('pageerror',e=>errors.push(e.message));
 let identityFailure='';
 let signedIn=false,quotaPayload,configPayload,recoveryPayload,failSave=false,failLogout=false;
 const operation={id:'review-operation',user_id:'alice',project:'project',kind:'session',state:'review',updated:Date.now(),images:{saved:4,missing:2}};
 const account={avatarUrl:'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="green"/></svg>',bio:'',website:'',emailVerified:true,id:'alice',name:'Alice',email:'alice@example.com',admin:1,role:'super_admin',role_revision:1,permissions:['gallery.manage','users.manage','operations.resolve','audit.read' ,'roles.manage','system.configure','audit.full'],paused:0,quota_limit:3,quota_used:1,quota_reserved:0,quota_available:2};
 let values=Object.fromEntries(CONFIG_FIELDS.filter(f=>f.type!=='secret').map(f=>[f.key,f.defaultValue]));
 const fields=CONFIG_FIELDS.filter(f=>f.module!=='system'||/TIMEOUT|CONCURRENCY/.test(f.key));
 await page.route('**/api/**',async route=>{const path=new URL(route.request().url()).pathname;let data={},status=200;
 if(path==='/api/cloud/me' && identityFailure==='network') return route.abort();
 if(path==='/api/cloud/me' && identityFailure==='503') return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({code:'AUTH_UNAVAILABLE'})});
 if(path==='/api/cloud/mode')data={cloud:true};else if(path==='/api/cloud/me'){status=signedIn?200:401;data=signedIn?{user:account,account}:{code:'UNAUTHENTICATED'};}
 else if(path==='/api/auth/me')data={user:account,expiresAt:new Date(Date.now()+3600000).toISOString()};
 else if(path==='/api/auth/profile'){Object.assign(account,route.request().postDataJSON());data={user:account};}
 else if(path==='/api/auth/login'){signedIn=true;data={user:account};}else if(path==='/api/auth/logout'){if(failLogout){status=503;data={code:'AUTH_UNAVAILABLE'};}else signedIn=false;}
 else if(path==='/api/admin/users')data=[account];else if(path.endsWith('/quota')){quotaPayload=route.request().postDataJSON();account.quota_limit+=quotaPayload.delta;account.quota_available+=quotaPayload.delta;data=account;}
 else if(path==='/api/config'){if(route.request().method()==='PUT'){configPayload=route.request().postDataJSON();if(failSave){status=409;data={code:'SYSTEM_BUSY'};}else values={...values,...configPayload.values};}if(status===200)data={modules:CONFIG_MODULES,fields,values,secretConfigured:{DREAMATIC_API_KEY:true,DREAMATIC_IMAGE_API_KEY:true}};}
 else if(path==='/api/admin/operations')data=[operation];
 else if(path==='/api/admin/resolve'){recoveryPayload=route.request().postDataJSON();operation.state=recoveryPayload.state;data={ok:true};}
 else if(path==='/api/sessions'&&route.request().method()==='POST'&&account.quota_available<1){status=409;data={code:'QUOTA_EXHAUSTED'};}
 else if(path==='/api/admin/config/test')data={status:'reachable',httpStatus:200,durationMs:25};
 else if(['/api/admin/audit','/api/admin/operations','/api/runs','/api/sessions','/api/assets'].includes(path))data=[];else if(path==='/api/health')data={ok:true};
 await route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});});
 await page.goto(`http://127.0.0.1:${server.address().port}/`);await page.getByRole('heading',{name:'Sign in to your cloud studio'}).waitFor();await page.waitForFunction(()=>document.querySelector('.studio-signin-brand img')?.naturalWidth>0);await page.screenshot({path:'/private/tmp/dreamatic-signin-desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:'/private/tmp/dreamatic-signin-mobile.png',fullPage:false});await page.getByRole('button',{name:'Show password'}).click();assert.equal(await page.locator('input[name=password]').getAttribute('type'),'text');await page.getByRole('button',{name:'Hide password'}).click();await page.setViewportSize({width:1440,height:900});await page.getByRole('textbox',{name:'Email',exact:true}).fill('alice@example.com');await page.getByLabel('Password',{exact:true}).fill('test-password-only');await page.getByRole('button',{name:'Sign in',exact:true}).click();
 const accountTrigger=page.getByTestId('cloud-account-trigger');await accountTrigger.waitFor();
 const toolbar=page.locator('.cloud-toolbar');
 const toolbarBefore=await toolbar.boundingBox();

 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('cloud-workspace-status',{detail:true})));
 await page.locator('.cloud-connection-notice').waitFor();
 const connectionCard=page.locator('.cloud-connection-notice');
 assert.deepEqual(await toolbar.boundingBox(),toolbarBefore,'the floating card must not shift the toolbar');
 assert.equal(await connectionCard.getByRole('status').locator('strong').textContent(),'Project sync delayed');
 await connectionCard.screenshot({path:'/tmp/dreamatic-connection-card-desktop.png'});
 for(const width of [390,320]){
  await page.setViewportSize({width,height:844});
  const cardBox=await connectionCard.boundingBox(), toolbarBox=await toolbar.boundingBox();
  assert.ok(cardBox.x>=0&&cardBox.x+cardBox.width<=width);
  assert.ok(cardBox.y>=toolbarBox.y+toolbarBox.height,'the card follows the wrapped mobile toolbar');
  assert.ok(await connectionCard.getByRole('button',{name:'Reconnect'}).evaluate(button=>{
   const rect=button.getBoundingClientRect();
   return button.contains(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2));
  }),'the connection card is above open mobile panels');

  assert.ok((await connectionCard.getByRole('button',{name:'Reconnect'}).boundingBox()).height>=44);
  if(width===390)await connectionCard.screenshot({path:'/tmp/dreamatic-connection-card-mobile.png'});
 }
 await page.setViewportSize({width:1440,height:900});

 await page.evaluate(()=>window.dispatchEvent(new Event('cloud-permissions-changed')));
 await page.waitForTimeout(150);
 assert.equal(await page.locator('.cloud-connection-notice').count(),1,'identity success must not hide workspace failure');
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('cloud-workspace-status',{detail:false})));
 await page.locator('.cloud-connection-notice').waitFor({state:'detached'});

 await page.locator('.workspace-header').waitFor();assert.equal(await page.locator('.workspace-header button[title="Open project assets folder"]').count(),0);assert.equal(await page.locator('.workspace-header .language-toggle').count(),0);assert.equal(await page.locator('.cloud-toolbar .language-toggle').count(),1);
 assert.equal(await accountTrigger.locator('img').count(),1);
 await page.getByRole('button',{name:'Dreamatic · Art menu',exact:true}).click();const brandMenu=page.getByRole('menu',{name:'Dreamatic · Art menu',exact:true});assert.equal(await brandMenu.getByRole('menuitem').count(),1);assert.equal(await brandMenu.getByRole('menuitem',{name:'Settings',exact:true}).count(),0);assert.equal(await brandMenu.getByRole('menuitem',{name:'GitHub',exact:true}).count(),0);await brandMenu.getByRole('menuitem',{name:'About Dreamatic · Art',exact:true}).click();const about=page.getByRole('dialog',{name:'Dreamatic · Art',exact:true});await about.waitFor();assert.equal(await about.getByRole('link',{name:'GitHub',exact:true}).count(),0);assert.equal(await about.getByRole('link',{name:'Official website',exact:true}).count(),1);assert.equal(await about.locator('.about-links').count(),1);await about.getByRole('button',{name:'Close about',exact:true}).click();
 const controls=page.locator('.cloud-toolbar-actions > *');assert.equal(await controls.last().getAttribute('data-testid'),'cloud-account-trigger');
 await accountTrigger.click();await page.getByRole('menuitem',{name:'Personal profile'}).click();
 const profile=page.getByRole('dialog',{name:'Personal profile'});await profile.getByLabel('Name',{exact:true}).fill('Updated Alice');await profile.getByRole('button',{name:'Save changes'}).click();await profile.getByRole('status').filter({hasText:'Profile saved'}).waitFor();await profile.getByRole('button',{name:'Close',exact:true}).click();await accountTrigger.filter({hasText:'Updated Alice'}).waitFor();
 await accountTrigger.focus();await page.keyboard.press('ArrowDown');await page.getByRole('menuitem',{name:'Account security'}).click();await page.getByRole('dialog',{name:'Account security'}).getByLabel('Current password').waitFor();await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();
 await accountTrigger.click();await page.waitForTimeout(180);await page.screenshot({path:'/private/tmp/dreamatic-account-menu.png',fullPage:true});await page.keyboard.press('Escape');assert.equal(await accountTrigger.getAttribute('aria-expanded'),'false');
 await page.getByRole('button',{name:'Administration',exact:true}).click();
 const settings=page.getByRole('region',{name:'Model service settings'});
 await settings.getByRole('tab',{name:'Reasoning',exact:true}).waitFor();assert.equal(await settings.getByRole('tab').count(),5);
 assert.equal(await settings.locator('details').getAttribute('open'),null);
 await settings.getByLabel('Reasoning API key',{exact:true}).fill('test-write-only-key');
 await settings.getByLabel('Default reasoning model',{exact:true}).fill('draft-model');
 // A transient identity failure must preserve the mounted form and its draft.
 for (const failure of ['503','network']) {
  identityFailure=failure;
  await page.evaluate(()=>window.dispatchEvent(new Event('cloud-permissions-changed')));
  await page.locator('.cloud-connection-notice').waitFor();
  assert.equal(await settings.getByLabel('Default reasoning model',{exact:true}).inputValue(),'draft-model');
  assert.equal(await page.locator('.cloud-shell [inert]').count(),0);
  assert.equal(await page.locator('.cloud-error').count(),0);
  assert.equal(await page.locator('.connection-banner').count(),0);
  identityFailure='';
  await page.getByRole('button',{name:'Reconnect',exact:true}).click();
  await page.locator('.cloud-connection-notice').waitFor({state:'detached'});
  assert.equal(await settings.getByLabel('Default reasoning model',{exact:true}).inputValue(),'draft-model');
 }

 await settings.getByRole('tab',{name:'Image',exact:true}).click();await settings.getByLabel('Image model',{exact:true}).fill('draft-image');
 await settings.locator('.config-advanced summary').click();assert.ok(await settings.locator('details').getAttribute('open')!==null);
 await settings.getByRole('tab',{name:'Reasoning',exact:true}).click();assert.equal(await settings.getByLabel('Default reasoning model',{exact:true}).inputValue(),'draft-model');assert.equal(await settings.getByLabel('Reasoning API key',{exact:true}).inputValue(),'test-write-only-key');assert.equal(await settings.locator('details').getAttribute('open'),null);
 await page.getByRole('button',{name:'Users & allowances',exact:true}).click();await page.getByRole('heading',{name:'Users & generation allowances'}).waitFor();
 await page.getByRole('button',{name:'Adjust allowance',exact:true}).first().click();
 const dialog=page.getByRole('dialog');await dialog.getByRole('spinbutton').fill('2');await dialog.getByRole('textbox',{name:'Reason',exact:true}).fill('Test credit');await dialog.getByRole('button',{name:'Apply',exact:true}).click();await page.getByRole('status').filter({hasText:'Changes applied'}).waitFor();assert.deepEqual(quotaPayload,{delta:2,reason:'Test credit'});
 await page.screenshot({path:'/private/tmp/dreamatic-admin-users-redesign.png',fullPage:true});
 await page.getByRole('button',{name:'Task recovery',exact:true}).click();await page.getByRole('button',{name:'Allow image resume',exact:true}).click();
 const recovery=page.getByRole('dialog',{name:'Allow image resume after review'});await recovery.getByLabel('Reason',{exact:true}).fill('Provider confirms the requests ended');await recovery.getByRole('button',{name:'Apply',exact:true}).click();assert.equal(recoveryPayload,undefined);
 await recovery.getByRole('checkbox').check();await recovery.getByRole('button',{name:'Apply',exact:true}).click();await page.getByRole('status').filter({hasText:'Changes applied'}).waitFor();assert.deepEqual(recoveryPayload,{id:operation.id,state:'waiting',reason:'Provider confirms the requests ended',confirmed:true});await page.getByText('Ready to resume images',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Model services',exact:true}).click();assert.equal(await settings.getByLabel('Default reasoning model',{exact:true}).inputValue(),'draft-model');
 failSave=true;await settings.getByRole('button',{name:'Save and apply',exact:true}).click();await settings.getByRole('alert').waitFor();assert.equal(await settings.getByLabel('Default reasoning model',{exact:true}).inputValue(),'draft-model');
 failSave=false;await settings.getByRole('button',{name:'Save and apply',exact:true}).click();await settings.getByRole('status').filter({hasText:'Configuration saved'}).waitFor();assert.equal(configPayload.secrets.DREAMATIC_API_KEY,'test-write-only-key');assert.equal(configPayload.values.DREAMATIC_IMAGE_MODEL,'draft-image');assert.equal(await settings.getByLabel('Reasoning API key',{exact:true}).inputValue(),'');

 await settings.getByRole('tab',{name:'Runtime',exact:true}).click();await settings.getByLabel('Image generation timeout (ms)',{exact:true}).fill('600000');await settings.getByRole('button',{name:'Save and apply',exact:true}).click();await settings.getByRole('status').filter({hasText:'Configuration saved'}).waitFor();assert.equal(configPayload.values.DREAMATIC_IMAGE_TIMEOUT_MS,'600000');await settings.getByRole('tab',{name:'Reasoning',exact:true}).click();
 await settings.getByRole('button',{name:'Test connection',exact:true}).click();await settings.getByRole('status').filter({hasText:'Connection available'}).waitFor();
 await settings.getByRole('button',{name:'Clear Reasoning API key',exact:true}).click();await settings.getByRole('button',{name:'Save and apply',exact:true}).click();await settings.getByRole('status').filter({hasText:'Configuration saved'}).waitFor();assert.deepEqual(configPayload.clearSecrets,['DREAMATIC_API_KEY']);
 await settings.getByRole('tab',{name:'Reasoning',exact:true}).focus();await page.keyboard.press('ArrowRight');assert.equal(await settings.getByRole('tab',{name:'Image',exact:true}).getAttribute('aria-selected'),'true');
 await page.screenshot({path:'/private/tmp/dreamatic-admin-models-redesign.png',fullPage:true});
 for(const width of [390,320]){await page.setViewportSize({width,height:844});await accountTrigger.click();await page.getByRole('menu').waitFor();await page.waitForTimeout(180);const bounds=await page.getByRole('menu').boundingBox();assert.ok(bounds.x>=0&&bounds.x+bounds.width<=width);await page.screenshot({path:`/private/tmp/dreamatic-account-menu-${width}.png`,fullPage:true});await page.keyboard.press('Escape');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await settings.getByRole('tab',{name:'Video',exact:true}).click();await settings.getByRole('tab',{name:'Reasoning',exact:true}).click();await page.screenshot({path:`/private/tmp/dreamatic-admin-mobile-${width}.png`,fullPage:true});}
 await page.getByRole('button',{name:'中文',exact:true}).click();await page.getByRole('region',{name:'模型服务设置'}).getByRole('tab',{name:'推理模型',exact:true}).waitFor();
 await page.getByRole('button',{name:'返回工作台',exact:true}).click();account.quota_available=0;account.quota_used=account.quota_limit;await page.evaluate(()=>window.dispatchEvent(new Event('cloud-quota-changed')));await page.waitForFunction(()=>document.querySelector('.cloud-allowance-summary div:last-child dd')?.textContent==='0');
 if(await page.getByRole('button',{name:'展开项目面板',exact:true}).count())await page.getByRole('button',{name:'展开项目面板',exact:true}).click();
 await page.getByRole('button',{name:'新建项目',exact:true}).click();const zeroDialog=page.getByRole('dialog',{name:'可用额度不足',exact:true});await zeroDialog.waitFor();await zeroDialog.getByRole('button',{name:'知道了',exact:true}).click();await zeroDialog.waitFor({state:'detached'});await page.getByRole('button',{name:'新建项目',exact:true}).click();await page.getByRole('dialog',{name:'可用额度不足',exact:true}).waitFor();await page.keyboard.press('Escape');await page.setViewportSize({width:1440,height:900});
 signedIn=false;
 await page.evaluate(()=>window.dispatchEvent(new Event('cloud-permissions-changed')));
 await page.locator('input[name=password]').waitFor();
 assert.equal(await page.locator('.cloud-workbench').count(),0);
 await page.locator('input[name=email]').fill('alice@example.com');
 await page.locator('input[name=password]').fill('test-password-only');
 await page.locator('button[type=submit]').click();
 await accountTrigger.waitFor();
 failLogout=true;await accountTrigger.click();await page.getByRole('menuitem',{name:'退出登录',exact:true}).click();await page.getByRole('alert').waitFor();assert.equal(new URL(page.url()).pathname,'/');assert.equal(await page.getByRole('menuitem',{name:'退出登录',exact:true}).count(),1);failLogout=false;
 await page.route(`http://127.0.0.1:${server.address().port}/`,route=>route.fulfill({contentType:'text/html',body:'<h1>Website home</h1>'}));await page.getByRole('menuitem',{name:'退出登录',exact:true}).click();await page.getByRole('heading',{name:'Website home'}).waitFor();assert.equal(new URL(page.url()).pathname,'/');assert.deepEqual(errors,[]);
});
