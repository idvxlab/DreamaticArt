import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
test('Gallery row actions, share preview, return confirmation, approval and scrolling work in both languages',{timeout:90000},async()=>{
 const browser=await chromium.launch({executablePath:process.env.DREAMATIC_HTML_BROWSER_EXECUTABLE||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
 try{for(const lang of ['zh','en']){
  const context=await browser.newContext({viewport:{width:1440,height:1000}});await context.addInitScript(l=>localStorage.setItem('dreamatic-ui-language',l),lang);
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));const now=new Date().toISOString();let payload,deleted=false,requests=0;
  const project={id:'published-test',title:'Review project',creator:{name:'Alice'},state:'published',revision:1,approved:'approved',pending:'candidate',hasOwner:true,previewUrl:'/gallery-assets/published-test/artifacts/index.html',preview:{version:'candidate',entry:'artifacts/index.html'},created:now,updated:now,reason:''};
  await context.route('**/*',async route=>{const r=route.request(),p=new URL(r.url()).pathname;let data={};
   if(p.startsWith('/gallery-assets/'))return route.fulfill({contentType:'text/html',body:'<h1>Shared design</h1>'});
   if(p.startsWith('/api/')){
    if(p.includes('/submissions/'))return route.fulfill({contentType:'text/html',body:'<h1>Private review</h1>'});
    if(p==='/api/cloud/mode')data={cloud:true};else if(p==='/api/cloud/me')data={user:{id:'admin',name:'Admin',email:'admin@example.invalid'},account:{admin:1,role:'admin',role_revision:1,permissions:['gallery.manage','users.manage','operations.resolve','audit.read'],quota_limit:3,quota_used:0,quota_reserved:0,quota_available:3}};
    else if(p==='/api/config')data={modules:[],fields:[],values:{},secretConfigured:{}};
    else if(p==='/api/admin/gallery')data={projects:deleted?[]:Array.from({length:25},(_,i)=>({...project,id:i?'project-'+i:project.id,title:i?'Design study '+i:project.title,hasOwner:i!==1})),total:deleted?0:25};
    else if(p.endsWith('/actions')){
     payload=r.postDataJSON();requests++;assert.ok(r.headers()['idempotency-key']);assert.equal(payload.revision,project.revision);project.revision++;
     if(payload.action==='take_down'){project.state='returned';project.approved=null;project.pending=null;project.preview=null;project.reason=payload.reason;}
     if(payload.action==='block')project.state='blocked';if(payload.action==='restore')project.state='published';
     if(payload.action==='approve'){project.state='published';project.approved='candidate';project.pending=null;}
     if(payload.action==='delete')deleted=true;
     data={state:project.state};
    }else if(p==='/api/admin/gallery/published-test')data={...project,submissions:[{id:'candidate',state:'pending',digest:'test-digest',entry:'artifacts/index.html'}],audit:[],deletion:null};
    else data=[];
    return route.fulfill({contentType:'application/json',body:JSON.stringify(data)});
   }
   if(p.startsWith('/art/')){const rel=p==='/art/admin'?'index.html':p.slice(5);try{return route.fulfill({body:await readFile(path.join(path.resolve('apps/web/dist'),rel)),contentType:rel.endsWith('.js')?'text/javascript':rel.endsWith('.css')?'text/css':rel.endsWith('.svg')?'image/svg+xml':'text/html'})}catch{}}
   return route.abort();
  });
  const name=(zh,en)=>lang==='zh'?zh:en;
  async function visit(){await page.goto('https://studio.example/art/admin');await page.getByRole('button',{name:name('公开项目管理','Public project management'),exact:true}).click();await page.locator('.gallery-row-actions').first().waitFor();}
  await visit();
  const list=page.locator('.gallery-list-scroll'),first=page.locator('tbody tr').first(),actions=first.locator('.gallery-row-actions');
  assert.equal(await page.getByRole('button',{name:name('查看详情','View details')}).count(),0);
  assert.equal(await page.locator('dialog').count(),0);
  const preview=first.getByRole('link',{name:name('预览','Preview'),exact:true});assert.equal(await preview.getAttribute('href'),project.previewUrl);assert.equal(await preview.getAttribute('target'),'_blank');assert.match(await preview.getAttribute('rel'),/noopener/);assert.match(await preview.getAttribute('rel'),/noreferrer/);
  const [popup]=await Promise.all([page.waitForEvent('popup'),preview.click()]);await popup.getByRole('heading',{name:'Shared design'}).waitFor();assert.match(popup.url(),/\/gallery-assets\/published-test\/artifacts\/index.html$/);assert.equal(page.url(),'https://studio.example/art/admin');assert.equal(await popup.evaluate(()=>window.opener===null),true);await popup.close();
  for(const viewport of [{width:1440,height:1000},{width:900,height:900},{width:390,height:844}]){
   await page.setViewportSize(viewport);assert.equal(await list.evaluate(el=>el.clientHeight>100&&el.scrollHeight>el.clientHeight),true);
   await list.hover();await page.mouse.wheel(0,900);await page.waitForFunction(()=>document.querySelector('.gallery-list-scroll').scrollTop>0);await list.evaluate(el=>el.scrollTop=0);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   const boxes=await actions.locator('a,button').evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right}}));
   assert.equal(boxes.length,4);assert.ok(boxes.every(b=>Math.abs(b.y-boxes[0].y)<2),'Four actions stay on one row');assert.ok(boxes[0].x>=0&&boxes.at(-1).right<=viewport.width,'Actions fit viewport');
   const footer=await page.locator('.admin-pagination').boundingBox();assert.ok(footer.y+footer.height<=viewport.height);
   await page.screenshot({path:`/private/tmp/gallery-row-actions-${lang}-${viewport.width}.png`});
  }
  assert.equal(await page.locator('tbody tr').nth(1).getByRole('button',{name:name('退回','Return'),exact:true}).isEnabled(),false,'Unowned legacy work cannot be returned to an unknown author');
  // Block and restore need reasons, without opening a detail modal.
  for(const [zh,en,action] of [['屏蔽','Block','block'],['恢复','Restore','restore']]){
   await first.getByRole('button',{name:name(zh,en),exact:true}).click();const dialog=page.locator('.gallery-action-dialog');await dialog.locator('textarea').first().fill('Visibility adjustment');await dialog.locator('button[type=submit]').click();await dialog.waitFor({state:'detached'});assert.equal(payload.action,action);
   await first.getByRole('button',{name:name(action==='block'?'恢复':'屏蔽',action==='block'?'Restore':'Block'),exact:true}).waitFor();
  }
  await first.getByRole('button',{name:name('退回','Return'),exact:true}).click();let dialog=page.locator('.gallery-action-dialog');await dialog.waitFor();assert.match(await dialog.innerText(),lang==='zh'?/物理删除/:/physically remove/);
  let submit=dialog.locator('button[type=submit]');assert.equal(await submit.isEnabled(),false);await dialog.locator('textarea').first().fill('Please revise');assert.equal(await submit.isEnabled(),false);await dialog.locator('input').fill('wrong');assert.equal(await submit.isEnabled(),false);await dialog.locator('input').fill('Review project');await submit.click();await dialog.waitFor({state:'detached'});assert.equal(payload.action,'take_down');assert.equal(payload.confirm,'Review project');await first.getByText(name('已退回','Returned'),{exact:true}).waitFor();assert.equal(await first.getByRole('button',{name:name('预览','Preview'),exact:true}).isEnabled(),false);
  // Review remains available with fixed submission ID and digest.
  project.pending='candidate';project.preview={version:'candidate',entry:'artifacts/index.html'};
  await page.getByRole('button',{name:name('发布审核','Publication review'),exact:true}).click();await first.getByRole('button',{name:name('批准','Approve'),exact:true}).waitFor();
  assert.match(await first.getByRole('link',{name:name('预览','Preview'),exact:true}).getAttribute('href'),/^\/api\/admin\/gallery\/published-test\/submissions\/candidate\/files\//);
  await first.getByRole('button',{name:name('批准','Approve'),exact:true}).click();dialog=page.locator('.gallery-action-dialog');await dialog.locator('textarea').first().fill('Approved revision');await dialog.locator('button[type=submit]').click();await dialog.waitFor({state:'detached'});assert.equal(payload.action,'approve');assert.equal(payload.submissionId,'candidate');assert.equal(payload.digest,'test-digest');
  await first.getByRole('button',{name:name('删除','Delete'),exact:true}).click();dialog=page.locator('.gallery-action-dialog');submit=dialog.locator('button[type=submit]');await dialog.locator('textarea').first().fill('Delete test content');assert.equal(await submit.isEnabled(),false);await dialog.locator('input').fill('Review project');await submit.click();await dialog.waitFor({state:'detached'});assert.equal(payload.action,'delete');assert.equal(payload.confirm,'Review project');assert.equal(requests,5);assert.deepEqual(errors,[]);
  await context.close();
 }}finally{await browser.close()}
});
