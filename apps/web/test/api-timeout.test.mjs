import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
async function loadApi(){
 const options={compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}};
 const client=ts.transpileModule(await readFile(new URL('../src/cloud-client.ts',import.meta.url),'utf8'),options).outputText;
 const clientUrl='data:text/javascript;base64,'+Buffer.from(client).toString('base64');
 const source=(await readFile(new URL('../src/api.ts',import.meta.url),'utf8')).replace("from './cloud-client'",'from '+JSON.stringify(clientUrl));
 const {outputText}=ts.transpileModule(source,options);
 return import('data:text/javascript;base64,'+Buffer.from(outputText).toString('base64')+'#'+Math.random());
}
function blocked(signal){return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));}
test('project creation times out without retries, then a successful request remains usable',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});let calls=0;
 t.mock.method(globalThis,'fetch',(_url,{signal})=>{calls++;return blocked(signal)});
 const api=await loadApi();const pending=assert.rejects(api.createSession(),/Reconnect to refresh the project list/);
 t.mock.timers.tick(15000);await pending;assert.equal(calls,1);
 globalThis.fetch=async()=>new Response(JSON.stringify({id:'created'}),{status:201});
 assert.equal((await api.createSession()).id,'created');
});
test('timeout includes stalled response bodies and clears deduplicated GET state for reconnect',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});let bodyStarted=false;
 t.mock.method(globalThis,'fetch',async(_url,{signal})=>({status:200,ok:true,json(){bodyStarted=true;return blocked(signal)}}));
 const api=await loadApi();const pending=assert.rejects(api.listRuns(),/Reconnect to refresh the project list/);
 while(!bodyStarted)await Promise.resolve();t.mock.timers.tick(15000);await pending;
 globalThis.fetch=async()=>new Response(JSON.stringify([{id:'recovered'}]),{headers:{etag:'"one"'}});
 assert.equal((await api.listRuns())[0].id,'recovered');
 globalThis.fetch=async(_url,init)=>{assert.equal(init.headers['If-None-Match'],'"one"');return new Response(null,{status:304})};
 assert.equal((await api.listRuns())[0].id,'recovered');
});
test('ordinary HTTP errors keep their original explanation',async t=>{
 t.mock.method(globalThis,'fetch',async()=>new Response(JSON.stringify({error:'Disk unavailable'}),{status:500}));
 const api=await loadApi();await assert.rejects(api.createSession(),/Disk unavailable/);
});


test('workflow stream delivers messages and closes on unsubscribe',async t=>{
 const sources=[];const previous=Object.getOwnPropertyDescriptor(globalThis,'EventSource');t.after(()=>previous?Object.defineProperty(globalThis,'EventSource',previous):delete globalThis.EventSource);Object.defineProperty(globalThis,'EventSource',{value:class{constructor(url){this.url=url;sources.push(this)}close(){this.closed=true}},configurable:true});
 const api=await loadApi();let messages=0;const close=api.streamWorkflow('demo',()=>messages++);sources[0].onmessage({data:'{"type":"snapshot","workflow":[]}'});assert.equal(messages,1);close();assert.equal(sources[0].closed,true);
});

test('late GET from a previous identity cannot repopulate the cache', async t => {
 let resolveOld;
 t.mock.method(globalThis,'fetch',()=>new Promise(resolve=>{resolveOld=resolve}));
 const api=await loadApi();const pending=api.listRuns();api.resetApiCache();
 resolveOld(new Response(JSON.stringify([{id:'old-user'}]),{headers:{etag:'"old"'}}));await pending;
 globalThis.fetch=async(_url,init)=>{assert.equal(init.headers?.['If-None-Match'],undefined);return new Response('[]')};
 assert.deepEqual(await api.listRuns(),[]);
});

test('workflow reconnect backs off, then unsubscribing cancels retries', async t => {
 t.mock.timers.enable({apis:['setTimeout']});const sources=[];
 const previous=Object.getOwnPropertyDescriptor(globalThis,'EventSource');t.after(()=>previous?Object.defineProperty(globalThis,'EventSource',previous):delete globalThis.EventSource);Object.defineProperty(globalThis,'EventSource',{value:class{constructor(){sources.push(this)}close(){this.closed=true}},configurable:true});
 const api=await loadApi();const close=api.streamWorkflow('demo',()=>{});
 sources[0].onerror();assert.equal(sources[0].closed,true);
 t.mock.timers.tick(999);assert.equal(sources.length,1);t.mock.timers.tick(1);assert.equal(sources.length,2);
 sources[1].onerror();close();t.mock.timers.tick(30000);assert.equal(sources.length,2);
});

test('media upload reports bytes, clears abort handlers and expires identity on 401', async t => {
 let xhr;const previousWindow=globalThis.window,previousXHR=globalThis.XMLHttpRequest;
 const events=[];globalThis.window={dispatchEvent:event=>events.push(event.type)};
 globalThis.XMLHttpRequest=class{constructor(){xhr=this;this.upload={}}open(){}setRequestHeader(){}send(){}abort(){this.onabort()}};
 t.after(()=>{previousWindow===undefined?delete globalThis.window:globalThis.window=previousWindow;previousXHR===undefined?delete globalThis.XMLHttpRequest:globalThis.XMLHttpRequest=previousXHR});
 const api=await loadApi();const controller=new AbortController();let progress;
 const request=api.uploadCanvasMedia('demo',{name:'test.png',type:'image/png'},{signal:controller.signal,onProgress:value=>progress=value});
 xhr.upload.onprogress({lengthComputable:true,loaded:50,total:100});assert.equal(progress,.5);
 xhr.status=201;xhr.onload();await request;
 const cancelled=api.uploadCanvasMedia('demo',{name:'test.png'},{signal:controller.signal,onProgress(){}});const rejection=assert.rejects(cancelled,/cancelled/);controller.abort();await rejection;
 const expired=api.uploadCanvasMedia('demo',{name:'test.png'},{signal:new AbortController().signal,onProgress(){}});const failure=assert.rejects(expired);xhr.status=401;xhr.responseText='{}';xhr.onload();await failure;assert.deepEqual(events,['cloud-session-expired']);
});

test('version PDF rejects an older server response instead of downloading a different design', async t => {
 let calls=0;
 t.mock.method(globalThis,'fetch',async(url)=>{calls++;assert.equal(url,'/api/runs/project/portfolio?versionId=selected-version');return Response.json({path:'runs/project/artifacts/portfolio.pdf',bytes:100,sha256:'old-root-pdf'})});
 const api=await loadApi();await assert.rejects(api.downloadPortfolio('project','selected-version'),/PDF version mismatch/);assert.equal(calls,1);
});
