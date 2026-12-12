import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CloudStore } from '../dist/cloud-store.js';
const user={id:'alice',email:'alice@example.com',name:'Alice'};
function fixture(t){const store=new CloudStore(':memory:');t.after(()=>store.close());store.ensure(user);return store;}
const reserve=(s,resource,key=resource,input={prompt:'design'})=>s.reserve(user.id,'solution','project',resource,input,key);
test('initial allowance is idempotent; three committed generations exhaust allowance',t=>{const s=fixture(t);s.ensure(user);assert.equal(s.user(user.id).quota_available,3);for(let i=0;i<3;i++){const op=reserve(s,'task'+i);assert.equal(s.user(user.id).quota_reserved,1);s.settle(op.operation.id,'succeeded');s.settle(op.operation.id,'failed');}assert.equal(s.user(user.id).quota_used,3);assert.throws(()=>reserve(s,'four'),{code:'QUOTA_EXHAUSTED'});});
test('reservations serialize requests; failure returns exactly one use; receipts bind payload',t=>{const s=fixture(t),a=reserve(s,'one');assert.throws(()=>reserve(s,'two'),{code:'USER_BUSY'});assert.equal(reserve(s,'one').replay,true);assert.throws(()=>reserve(s,'one','one',{prompt:'different'}),{code:'IDEMPOTENCY_CONFLICT'});s.settle(a.operation.id,'failed');s.settle(a.operation.id,'failed');assert.equal(s.user(user.id).quota_available,3);const retry=reserve(s,'one','retry');assert.equal(retry.operation.id,a.operation.id);s.settle(retry.operation.id,'succeeded');assert.equal(s.user(user.id).quota_used,1);});
test('administrative adjustments preserve committed quota; suspension and role changes are audited',t=>{const s=fixture(t),op=reserve(s,'one');assert.throws(()=>s.adjust('operator',user.id,-3,'reduce'),{code:'QUOTA_BELOW_COMMITTED'});assert.throws(()=>s.adjust('operator',user.id,1,''),{code:'REASON_REQUIRED'});s.adjust('operator',user.id,4,'credit');assert.equal(s.user(user.id).quota_limit,7);s.setFlag('operator',user.id,'paused',true,'abuse');s.settle(op.operation.id,'failed');assert.throws(()=>reserve(s,'two'),{code:'ACCOUNT_PAUSED'});s.setFlag('operator',user.id,'admin',true,'bootstrap');assert.equal(s.user(user.id).admin,1);assert.ok(s.db.prepare('SELECT * FROM audit').all().length>=5);});
test('clarification continues one operation and one reservation; global capacity applies',t=>{const s=fixture(t),first=s.reserve(user.id,'session','project','session',{text:'brief'},'first');s.settle(first.operation.id,'waiting');const second=s.reserve(user.id,'session','project','session',{text:'answer'},'second',true);assert.equal(first.operation.id,second.operation.id);assert.equal(s.user(user.id).quota_reserved,1);s.settle(second.operation.id,'succeeded');assert.equal(s.user(user.id).quota_used,1);});
test('two database connections cannot consume the last allowance twice and restarts retain pending reservations',async t=>{const root=await mkdtemp(join(tmpdir(),'dreamatic-quota-'));t.after(()=>rm(root,{recursive:true,force:true}));const path=join(root,'cloud.sqlite'),a=new CloudStore(path,1),b=new CloudStore(path,1);t.after(()=>b.close());a.ensure(user);const first=reserve(a,'one');assert.throws(()=>reserve(b,'two'),{code:'USER_BUSY'});a.close();assert.equal(b.user(user.id).quota_reserved,1);b.settle(first.operation.id,'review');assert.equal(b.user(user.id).quota_available,0);b.settle(first.operation.id,'failed','operator','Confirmed no result');assert.equal(b.user(user.id).quota_available,1);});
test('global concurrency, user identity and invalid limits are enforced',t=>{const s=new CloudStore(':memory:',3,1);t.after(()=>s.close());s.ensure(user);s.ensure({id:'bob',email:'bob@example.com',name:'Bob'});reserve(s,'one');assert.throws(()=>s.reserve('bob','solution','p','b',{},'b'),{code:'SYSTEM_BUSY'});assert.throws(()=>s.reserve(user.id,'solution','p','bad',{},''),{code:'IDEMPOTENCY_KEY_REQUIRED'});assert.equal(s.user('bob').quota_available,3);assert.throws(()=>new CloudStore(':memory:',-1),/Invalid/);});

test('idempotency keys also bind the project and operation kind',t=>{const s=fixture(t);reserve(s,'one','same');assert.throws(()=>s.reserve(user.id,'solution','other-project','one',{prompt:'design'},'same'),{code:'IDEMPOTENCY_CONFLICT'});});

test('reviewed image resume keeps the original last allowance and settles at most once',t=>{
 const s=new CloudStore(':memory:',1);t.after(()=>s.close());s.ensure(user);
 const first=s.reserve(user.id,'session','project','session',{text:'original'},'original');
 s.settle(first.operation.id,'review');
 assert.equal(s.user(user.id).review_required,true);
 assert.throws(()=>s.reserve(user.id,'session','project','new',{text:'continue'},'blocked'),{code:'RECOVERY_REQUIRED'});
 assert.throws(()=>s.resolveReview(first.operation.id,'waiting','admin',''),{code:'REASON_REQUIRED'});
 s.resolveReview(first.operation.id,'waiting','admin','Provider confirms requests ended; no missing results to retrieve');
 assert.equal(s.user(user.id).quota_available,0);assert.equal(s.user(user.id).quota_reserved,1);assert.equal(s.user(user.id).review_required,false);
 assert.throws(()=>s.resolveReview(first.operation.id,'failed','other-admin','Concurrent review'),{code:'INVALID_RECOVERY'});
 const resumed=s.reserve(user.id,'session','project','session',{text:'continue'},'resume',true);
 assert.equal(resumed.operation.id,first.operation.id);assert.equal(resumed.replay,false);
 s.settle(resumed.operation.id,'succeeded');s.settle(resumed.operation.id,'failed');
 assert.equal(s.user(user.id).quota_used,1);assert.equal(s.user(user.id).quota_reserved,0);
 assert.equal(s.reserve(user.id,'session','project','session',{text:'continue'},'resume',true).replay,true);
 assert.equal(s.db.prepare("SELECT count(*) AS n FROM audit WHERE action='resolve'").get().n,1);
});
test('reviewed image resume survives a restart without a new reservation',async t=>{
 const root=await mkdtemp(join(tmpdir(),'dreamatic-reviewed-resume-'));t.after(()=>rm(root,{recursive:true,force:true}));const path=join(root,'cloud.sqlite');
 const s=new CloudStore(path,1);s.ensure(user);const first=s.reserve(user.id,'session','project','session',{text:'brief'},'first');s.settle(first.operation.id,'review');s.resolveReview(first.operation.id,'waiting','admin','Upstream finished');s.close();
 const reopened=new CloudStore(path,1);t.after(()=>reopened.close());const resumed=reopened.reserve(user.id,'session','project','session',{text:'continue'},'resume',true);
 assert.equal(resumed.operation.id,first.operation.id);assert.equal(reopened.user(user.id).quota_reserved,1);
});

test('unchanged identity checks do not write; profile updates preserve quota and administrator state',t=>{
 const s=fixture(t);s.adjust('operator',user.id,4,'credit');s.setFlag('operator',user.id,'admin',true,'grant');
 const before=s.db.prepare('SELECT total_changes() AS n').get().n;
 for(let i=0;i<5;i++)s.ensure(user);
 assert.equal(s.db.prepare('SELECT total_changes() AS n').get().n,before);
 const updated=s.ensure({...user,name:'Updated',email:'updated@example.com'});
 assert.equal(updated.name,'Updated');assert.equal(updated.email,'updated@example.com');
 assert.equal(updated.quota_limit,7);assert.equal(updated.admin,1);
});

test('project admission blocks unsettled tasks before quota and isolates users',t=>{
 const s=fixture(t);s.ensure({id:'bob',email:'bob@example.invalid',name:'Bob'});
 s.adjust('operator',user.id,-2,'one use');const op=reserve(s,'busy-task');
 for(const state of ['running','waiting','review']){
  s.db.prepare('UPDATE operations SET state=? WHERE id=?').run(state,op.operation.id);
  assert.throws(()=>s.beginProjectCreation(user.id),e=>e.code==='PROJECT_IN_PROGRESS'&&e.blockingOperation.projectId==='project'&&e.blockingOperation.state===state);
  const release=s.beginProjectCreation('bob');release();release();
 }
 assert.equal(s.user(user.id).quota_used,0);assert.equal(s.user(user.id).quota_reserved,1);
 s.settle(op.operation.id,'failed');const release=s.beginProjectCreation(user.id);
 assert.throws(()=>s.beginProjectCreation(user.id),{code:'PROJECT_CREATION_BUSY'});
 assert.throws(()=>reserve(s,'racing-generation'),{code:'USER_BUSY'});
 release();release();const second=reserve(s,'after-creation');assert.equal(second.replay,false);
 s.settle(second.operation.id,'succeeded');assert.throws(()=>s.beginProjectCreation(user.id),{code:'QUOTA_EXHAUSTED'});
});
