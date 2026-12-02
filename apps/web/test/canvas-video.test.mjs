import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'vite';
import {chromium} from 'playwright-core';
import {browserExecutable} from '../../../scripts/browser-executable.mjs';

test('video prompt offers native controls, submits exact command, restores video output and keeps provenance edges',{timeout:60000},async t=>{
 const executablePath=await browserExecutable();if(!executablePath){t.skip('Chromium unavailable');return;}
 const canvas=fileURLToPath(new URL('../src/components/Canvas.tsx',import.meta.url)),entry='virtual:video-canvas';
 const bundle=await build({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,logLevel:'silent',esbuild:{jsx:'automatic'},plugins:[{name:'fixture',resolveId:id=>id===entry?entry:undefined,load:id=>id===entry?`import React from 'react';import{createRoot}from'react-dom/client';import{Canvas}from ${JSON.stringify(canvas)};createRoot(document.getElementById('root')).render(React.createElement(Canvas,{run:{id:'demo'},files:[{id:'artifacts/source.mp4',path:'artifacts/source.mp4',kind:'mp4',title:'Source',category:'assets',group:'Generated works'}],visible:true,onSelectFile(){}}));`:undefined}],build:{write:false,rollupOptions:{input:entry}}});
 const js=bundle.output.find(item=>item.type==='chunk').code,css=await readFile(new URL('../src/styles.css',import.meta.url),'utf8');
 let saved={version:1,runId:'demo',camera:{x:0,y:0,zoom:1},elements:[{id:'video',kind:'video',fileId:'artifacts/source.mp4',x:20,y:30,width:280,height:220},{id:'prompt',kind:'prompt',x:340,y:30,width:400,height:540,text:''}],edges:[{id:'input',source:'video',target:'prompt'}]},tasks=[],submission;
 const server=createServer(async(req,res)=>{
  res.setHeader('Content-Type','application/json');const url=new URL(req.url,'http://fixture');
  if(url.pathname==='/fixture.js'){res.setHeader('Content-Type','text/javascript');res.end(js);return;}
  if(url.pathname.endsWith('/canvas')){if(req.method==='PUT'){let body='';for await(const chunk of req)body+=chunk;saved=JSON.parse(body);}res.end(JSON.stringify(saved));return;}
  if(url.pathname.endsWith('/editor')){if(req.method==='POST'){let body='';for await(const chunk of req)body+=chunk;submission=JSON.parse(body);const task={...submission,status:'succeeded',attempt:1,createdAt:new Date().toISOString(),output:{id:'inputs/user-assets/muted.mp4',path:'inputs/user-assets/muted.mp4',kind:'mp4',title:'Muted',category:'assets',group:'Uploaded files'}};tasks.push(task);res.end(JSON.stringify(task));}else res.end(JSON.stringify(tasks));return;}
  if(url.pathname.endsWith('/solution-tasks')){res.end('[]');return;}
  if(url.pathname.endsWith('/files/content')){res.writeHead(404);res.end();return;}
  res.setHeader('Content-Type','text/html');res.end(`<style>${css}html,body,#root{margin:0;height:100%}.canvas-shell{height:100vh}</style><div id="root"></div><script type="module" src="/fixture.js"></script>`);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>{server.closeAllConnections();return new Promise(resolve=>server.close(resolve));});
 const browser=await chromium.launch({executablePath,headless:true});t.after(()=>browser.close());const page=await browser.newPage({viewport:{width:1500,height:950}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`http://127.0.0.1:${server.address().port}`);const prompt=page.locator('[data-element-id="prompt"]');await prompt.waitFor();await prompt.locator('summary',{hasText:'Video tools'}).click();
 await prompt.getByRole('button',{name:'Mute video',exact:true}).click();assert.equal(await prompt.locator('textarea').inputValue(),'/mute');
 await prompt.getByRole('button',{name:'Generate edit',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.canvas-media video').length===2);
 assert.deepEqual(submission.inputIds,['artifacts/source.mp4']);assert.equal(submission.prompt,'/mute');
 const output=page.locator(`[data-element-id="editor-output-${submission.id}"]`);assert.equal(await output.locator('video').count(),1);
 await page.waitForTimeout(1200);assert.ok(saved.edges.some(e=>e.source==='prompt'&&e.target===`editor-output-${submission.id}`));
 await page.reload();await page.waitForFunction(()=>document.querySelectorAll('.canvas-media video').length===2);assert.equal(await page.locator(`[data-element-id="editor-output-${submission.id}"] video`).count(),1);assert.deepEqual(errors,[]);
});
