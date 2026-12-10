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
