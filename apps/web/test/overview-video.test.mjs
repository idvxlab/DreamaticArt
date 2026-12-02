import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { chromium } from 'playwright-core';
import { browserExecutable } from '../../../scripts/browser-executable.mjs';
import { mediaCommand, videoPoster } from '../../server/dist/video-media.js';
import { mediaRange } from '../../server/dist/media-range.js';

test('generated works plays actual video, seeks over ranges, and keeps video controls outside navigation buttons', {timeout:60000}, async t => {
 const executablePath=await browserExecutable();if(!executablePath){t.skip('Chromium unavailable');return;}
 const folder=await mkdtemp(join(tmpdir(),'dreamatic-overview-video-'));t.after(()=>rm(folder,{recursive:true,force:true}));
 const path=join(folder,'motion.mp4'),poster=join(folder,'poster.jpg');
 await mediaCommand('ffmpeg',['-v','error','-y','-f','lavfi','-i','testsrc2=size=640x360:rate=24','-t','3','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart',path]);await videoPoster(path,poster);
 const video=await readFile(path),cover=await readFile(poster);
 const component=fileURLToPath(new URL('../src/components/ProjectOverview.tsx',import.meta.url)),entry='virtual:overview-video';
 const asset={path:'runs/demo/artifacts/motion.mp4',posterPath:'runs/demo/artifacts/poster.jpg',kind:'mp4',role:'generated',label:'Mine navigation',size:video.length,modifiedAt:'1'};
 const run={id:'demo',title:'Video project',status:'completed',stages:{build:'completed'},notes:[],documents:[],activity:[],agentSessions:[],assetCount:1};
 const bundle=await build({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,logLevel:'silent',esbuild:{jsx:'automatic'},plugins:[{name:'fixture',resolveId:id=>id===entry?entry:undefined,load:id=>id===entry?`import React from 'react';import{createRoot}from'react-dom/client';import{ProjectOverview}from ${JSON.stringify(component)};createRoot(document.getElementById('root')).render(React.createElement(ProjectOverview,{run:${JSON.stringify(run)},assets:[${JSON.stringify(asset)}],files:[],workflow:[],running:false,onNavigate(){window.navigated=true}}));`:undefined}],build:{write:false,rollupOptions:{input:entry}}});
 const js=bundle.output.find(item=>item.type==='chunk').code,css=await readFile(new URL('../src/styles.css',import.meta.url),'utf8');let ranges=0;
 const server=createServer((req,res)=>{
  if(req.url==='/fixture.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(js);return;}
  if(req.url.endsWith('poster.jpg')){res.writeHead(200,{'Content-Type':'image/jpeg'});res.end(cover);return;}
  if(req.url.endsWith('motion.mp4')){const range=req.headers.range?mediaRange(req.headers.range,video.length):undefined;if(range)ranges++;res.writeHead(range?206:200,{'Content-Type':'video/mp4','Accept-Ranges':'bytes','Content-Length':range?range.end-range.start+1:video.length,...(range?{'Content-Range':`bytes ${range.start}-${range.end}/${video.length}`}:{})});res.end(range?video.subarray(range.start,range.end+1):video);return;}
  res.writeHead(200,{'Content-Type':'text/html'});res.end(`<style>${css}body{margin:0}.project-overview{height:100vh}</style><div id="root"></div><script type="module" src="/fixture.js"></script>`);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>{server.closeAllConnections();return new Promise(resolve=>server.close(resolve));});
 const browser=await chromium.launch({executablePath,headless:true});t.after(()=>browser.close());const page=await browser.newPage({viewport:{width:1100,height:800}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`http://127.0.0.1:${server.address().port}`);const player=page.locator('.overview-video-card video');await player.waitFor();
 await page.waitForFunction(()=>document.querySelector('video')?.readyState>=1);
 assert.equal(await player.getAttribute('controls'),'');assert.equal(await player.evaluate(v=>Boolean(v.closest('button'))),false);assert.equal(await page.locator('.overview-images img').count(),0);
 await player.evaluate(async v=>{v.muted=true;await v.play();});await page.waitForFunction(()=>document.querySelector('video').currentTime>.2);await player.evaluate(v=>{v.pause();v.currentTime=1.5;});await page.waitForFunction(()=>Math.abs(document.querySelector('video').currentTime-1.5)<.15);
 assert.equal(await page.evaluate(()=>window.navigated),undefined);assert.ok(ranges>0);assert.deepEqual(errors,[]);
 await page.screenshot({path:'/private/tmp/dreamatic-overview-video-playback.png'});
 await page.setViewportSize({width:390,height:844});assert.equal(await player.evaluate(v=>v.getBoundingClientRect().right<=window.innerWidth),true);
 await page.reload();await page.locator('.overview-video-card video').waitFor();assert.equal(await page.locator('.overview-video-card').count(),1);
});
