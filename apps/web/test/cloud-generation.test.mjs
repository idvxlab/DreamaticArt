import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
async function client() {
 const source=await readFile(new URL('../src/cloud-client.ts',import.meta.url),'utf8');
 const {outputText}=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}});
 return import('data:text/javascript;base64,'+Buffer.from(outputText).toString('base64')+'#'+Math.random());
}
function browser(t) {
 const previousWindow=Object.getOwnPropertyDescriptor(globalThis,'window'),previousDocument=Object.getOwnPropertyDescriptor(globalThis,'document');
 t.after(()=>{for(const [key,value] of [['window',previousWindow],['document',previousDocument]]){if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key]}});
 Object.defineProperty(globalThis,'window',{configurable:true,value:{confirm(){assert.fail('Generation must not request quota confirmation')},dispatchEvent(){}}});
 Object.defineProperty(globalThis,'document',{configurable:true,value:{documentElement:{lang:'zh'}}});
}
test('available allowance submits without confirmation and retains an idempotency key after a network failure',async t=>{
 browser(t);const api=await client();api.setCloudAccount({quota_available:1,quota_reserved:0,paused:0});
 const keys=[];let fail=true;
 t.mock.method(globalThis,'fetch',async (_url,init)=>{keys.push(new Headers(init.headers).get('Idempotency-Key'));if(fail){fail=false;throw new Error('offline')}return new Response('{}')});
 const request={method:'POST',body:JSON.stringify({prompt:'design'})};
 await assert.rejects(api.appFetch('/api/solution-tasks',request),/offline/);
 await api.appFetch('/api/solution-tasks',request);
 assert.ok(keys[0]);assert.equal(keys[0],keys[1]);
});
test('zero allowance blocks a new generation with a useful message but allows reading existing works',async t=>{
 browser(t);const api=await client();api.setCloudAccount({quota_available:0,quota_reserved:0,paused:0});let calls=0;
 t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response('{}')});
 await assert.rejects(api.appFetch('/api/solution-tasks',{method:'POST',body:'{}'}),/生成额度已用完/);
 assert.equal(calls,0);await api.appFetch('/api/runs');assert.equal(calls,1);
});
test('a reserved operation can continue without a misleading exhaustion prompt',async t=>{
 browser(t);const api=await client();api.setCloudAccount({quota_available:0,quota_reserved:1,paused:0});
 t.mock.method(globalThis,'fetch',async()=>new Response('{}'));
 assert.equal((await api.appFetch('/api/sessions/session/messages',{method:'POST',body:'{}'})).status,200);
});

test('unreviewed remote results explain recovery instead of ordinary busy or quota exhaustion',async t=>{
 browser(t);const api=await client();api.setCloudAccount({quota_available:0,quota_reserved:1,review_required:true,paused:0});
 let blocker;window.dispatchEvent=event=>{if(event.type==='cloud-project-busy')blocker=event.detail};
 t.mock.method(globalThis,'fetch',async()=>new Response(JSON.stringify({code:'RECOVERY_REQUIRED',blockingOperation:{projectId:'project',state:'review'}}),{status:409,headers:{'Content-Type':'application/json'}}));
 const response=await api.appFetch('/api/sessions/session/messages',{method:'POST',body:'{}'});
 assert.equal(response.status,409);assert.deepEqual(blocker,{projectId:'project',state:'review'});
});

test('quota helper distinguishes a new generation from reserved continuation',async t=>{
 browser(t);const api=await client();api.setCloudAccount({quota_available:0,quota_reserved:1,paused:0});let notices=0;window.dispatchEvent=event=>{if(event.type==='cloud-quota-exhausted')notices++};
 assert.throws(()=>api.assertCloudAllowance(),/生成额度已用完/);assert.equal(notices,1);assert.doesNotThrow(()=>api.assertCloudAllowance(true));
});
test('server-side quota rejection also raises the warning when the cached balance was positive',async t=>{
 browser(t);const api=await client();api.setCloudAccount({quota_available:1,quota_reserved:0,paused:0});let notices=0;window.dispatchEvent=event=>{if(event.type==='cloud-quota-exhausted')notices++};
 t.mock.method(globalThis,'fetch',async()=>new Response(JSON.stringify({code:'QUOTA_EXHAUSTED'}),{status:409,headers:{'Content-Type':'application/json'}}));
 const response=await api.appFetch('/api/sessions',{method:'POST',body:'{}'});assert.equal(notices,1);assert.equal((await response.json()).code,'QUOTA_EXHAUSTED');
});
