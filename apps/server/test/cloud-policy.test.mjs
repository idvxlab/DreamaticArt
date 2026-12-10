import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {CloudStore} from '../dist/cloud-store.js';
import {beginGeneration,settleGeneration,cloudContext} from '../dist/cloud-policy.js';
import {requestImage,retryImage} from '../dist/image-request.js';
test('uncertain image submission stops cloud retries and retains its reservation for review',async t=>{
 const store=new CloudStore(':memory:'),user={id:'alice',email:'alice@example.com',name:'Alice'};t.after(()=>store.close());store.ensure(user);let calls=0;
 const server=createServer(async(req,res)=>{for await(const _chunk of req){}calls++;req.socket.destroy();});await new Promise(done=>server.listen(0,'127.0.0.1',done));t.after(()=>{server.closeAllConnections();server.close();});
 await cloudContext.run({store,user,key:'uncertain-image'},async()=>{
  const ticket=beginGeneration('editor','project','image',{prompt:'test'});
  const signal=new AbortController().signal;
  const result=await retryImage(()=>requestImage({url:`http://127.0.0.1:${server.address().port}/images`,apiKey:'test',model:'test',prompt:'test',size:'1024x1024',responseFormat:'b64_json',timeoutMs:5000,bodyIdleTimeoutMs:5000,signal}),{maxAttempts:3,signal,sleep:async()=>{}});
  assert.equal(result.ok,false);assert.equal(result.attempts,1);assert.equal(calls,1);settleGeneration(ticket,'failed');assert.equal(store.operation(ticket.operation.id).state,'review');assert.equal(store.user(user.id).quota_reserved,1);
 });
});
test('nested editor calls belong to the parent operation and cannot consume a second allowance',async t=>{
 const store=new CloudStore(':memory:'),user={id:'alice',email:'alice@example.com',name:'Alice'};t.after(()=>store.close());store.ensure(user);
 await cloudContext.run({store,user,key:'parent'},async()=>{const ticket=beginGeneration('session','project','session',{});cloudContext.getStore().parentOperation=ticket.operation.id;assert.equal(beginGeneration('editor','project','child',{}),undefined);settleGeneration(ticket,'succeeded');assert.equal(store.user(user.id).quota_used,1);});
});
