import { browserExecutable } from '../../../scripts/browser-executable.mjs';
import { chromium } from 'playwright-core';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { sendPrivateBytes, sendPrivateFile } from '../dist/private-resource.js';

test('private media revalidates, thumbnails preserve originals, and verified ranges reject tampering', async t => {
 const root=await mkdtemp(join(tmpdir(),'private-media-'));
 const image=await sharp({create:{width:1200,height:800,channels:3,background:'#44aaff'}}).png().toBuffer();
 const path=join(root,'image.png');await writeFile(path,image);
 const clip=Buffer.from('0123456789'.repeat(10000)),video=join(root,'video.webm');await writeFile(video,clip);
 const digest=createHash('sha256').update(clip).digest('hex');
 let revoked=false;const responses=[];
 const server=createServer(async(req,res)=>{
  res.on('finish',()=>responses.push({url:req.url,status:res.statusCode}));
  res.setHeader('Cache-Control','no-store');
  if(req.headers.cookie!=='session=alice'||revoked){res.writeHead(401);res.end();return;}
  if(req.url==='/page'){res.setHeader('Content-Type','text/html');res.end('<img src="/image">');return;}
  try {
   if(req.url.startsWith('/video'))await sendPrivateFile(req,res,video,'video/webm',digest);
   else if(req.url.startsWith('/buffer'))await sendPrivateBytes(req,res,image,'image/png');
   else await sendPrivateFile(req,res,path,'image/png');
  }catch{if(res.headersSent)res.destroy();else {res.setHeader('Cache-Control','no-store');res.writeHead(404);res.end();}}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(root,{recursive:true,force:true});});
 const get=(path,headers={},method='GET')=>fetch(`http://127.0.0.1:${server.address().port}${path}`,{method,headers:{Cookie:'session=alice',...headers}});
 const first=await get('/image');assert.equal(first.status,200);assert.equal(first.headers.get('cache-control'),'private, no-cache');assert.match(first.headers.get('vary'),/Cookie/);assert.deepEqual(Buffer.from(await first.arrayBuffer()),image);
 const executablePath=await browserExecutable();
 if(executablePath){
  const browser=await chromium.launch({executablePath,headless:true});
  try {
   const context=await browser.newContext();const origin=`http://127.0.0.1:${server.address().port}`;
   await context.addCookies([{name:'session',value:'alice',url:origin}]);
   const page=await context.newPage();await page.goto(origin+'/page');await page.locator('img').evaluate(img=>img.decode());
   responses.length=0;await page.reload();await page.locator('img').evaluate(img=>img.decode());
   assert.ok(responses.some(response=>response.url==='/image'&&response.status===304),'browser reload must reuse validated image bytes');
  }finally{await browser.close();}
 }
 const tag=first.headers.get('etag'),cached=await get('/image',{'If-None-Match':tag});assert.equal(cached.status,304);assert.equal(await cached.text(),'');
 assert.equal((await get('/image',{'If-None-Match':tag,Cookie:'session=bob'})).status,401);
 const small=await get('/image?w=320');assert.equal(small.status,200);assert.equal(small.headers.get('content-type'),'image/webp');const bytes=Buffer.from(await small.arrayBuffer());assert.equal((await sharp(bytes).metadata()).width,320);assert.ok(bytes.length<image.length);assert.deepEqual(await readFile(path),image);
 assert.equal((await get('/image?w=320',{'If-None-Match':small.headers.get('etag')})).status,304);
 assert.equal((await get('/image?w=321')).status,404);
 assert.equal((await get('/image',{},'HEAD')).headers.get('content-length'),String(image.length));
 const buffer=await get('/buffer');await buffer.arrayBuffer();assert.equal((await get('/buffer',{'If-None-Match':buffer.headers.get('etag')})).status,304);
 await writeFile(path,await sharp({create:{width:1200,height:800,channels:3,background:'#ff4400'}}).png().toBuffer());assert.equal((await get('/image',{'If-None-Match':tag})).status,200);
 const ranged=await get('/video',{Range:'bytes=10-19'});assert.equal(ranged.status,206);assert.equal(ranged.headers.get('content-range'),`bytes 10-19/${clip.length}`);assert.equal(await ranged.text(),'0123456789');
 assert.equal((await get('/video',{Range:'bytes=999999-'})).status,416);
 const full=await get('/video',{Range:'bytes=0-3','If-Range':'"old"'});assert.equal(full.status,200);assert.equal((await full.arrayBuffer()).byteLength,clip.length);
 const videoTag=ranged.headers.get('etag');await writeFile(video,Buffer.alloc(clip.length,1));assert.equal((await get('/video',{'If-None-Match':videoTag})).status,404);
 revoked=true;assert.equal((await get('/image',{'If-None-Match':tag})).status,401);
});
