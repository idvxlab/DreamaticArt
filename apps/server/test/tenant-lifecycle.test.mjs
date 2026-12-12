import test from 'node:test';
import assert from 'node:assert/strict';
import {CloudRuntime} from '../dist/cloud-runtime.js';
import {CloudStore} from '../dist/cloud-store.js';

test('tenant eviction protects active requests, running registries and all unsettled operations',async t=>{
 const runtime=Object.create(CloudRuntime.prototype);runtime.store=new CloudStore(':memory:');
 runtime.tenants=new Map();runtime.tenantAccess=new Map();let disposed=0;
 t.after(()=>runtime.store.close());
 for(const id of ['idle','request','busy','waiting','review','running','recent']){
  runtime.store.ensure({id,email:id+'@example.invalid',name:id});
  runtime.tenants.set(id,Promise.resolve({registry:{busy:id==='busy',dispose:async()=>disposed++},previews:{close:async()=>{}}}));
  runtime.tenantAccess.set(id,{lastUsed:id==='recent'?999:0,requests:id==='request'?1:0});
 }
 for(const state of ['waiting','review','running'])runtime.store.db.prepare('INSERT INTO operations VALUES(?,?,?,?,?,?,?,?)').run(state,state,'session','p',state,'h',state,0);
 await runtime.reapIdleTenants(1000,500);
 assert.equal(disposed,1);assert.equal(runtime.tenants.has('idle'),false);
 for(const id of ['request','busy','waiting','review','running','recent'])assert.equal(runtime.tenants.has(id),true,id);
});
