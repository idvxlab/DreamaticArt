import test from 'node:test';import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';import {mkdtemp,rm,readFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {randomUUID} from 'node:crypto';
import {CloudStore} from '../dist/cloud-store.js';import {initializeSuperAdmin} from '../../../scripts/cloud-super-admin.mjs';
const person=id=>({id,email:id+'@example.invalid',name:id});
function fixture(t){const s=new CloudStore(':memory:');t.after(()=>s.close());for(const id of ['root','admin','user'])s.ensure(person(id));s.bootstrapSuperAdmin(person('root'),'Initialize');s.setFlag('operator','admin','admin',true,'Legacy administrator');return s}
test('roles enforce capability boundaries, target protection and live revocation',t=>{
 const s=fixture(t);assert.ok(s.user('root').permissions.includes('system.configure'));assert.equal(s.user('admin').admin,1);assert.equal(s.user('user').admin,0);
 assert.throws(()=>s.requirePermission('admin','system.configure'),{code:'SUPER_ADMIN_REQUIRED'});assert.throws(()=>s.requirePermission('user','gallery.manage'),{code:'ADMIN_REQUIRED'});
 s.adjust('admin','user',1,'Credit');assert.throws(()=>s.adjust('admin','root',1,'Credit'),{code:'MANAGED_ROLE_PROTECTED'});assert.throws(()=>s.setFlag('admin','admin','paused',true,'Pause'),{code:'MANAGED_ROLE_PROTECTED'});assert.throws(()=>s.setFlag('root','root','paused',true,'Pause'),{code:'SUPER_ADMIN_PROTECTED'});
 assert.throws(()=>s.changeRole('admin','user','admin',1,'Escalate',randomUUID()),{code:'SUPER_ADMIN_REQUIRED'});assert.throws(()=>s.changeRole('root','user','super_admin',1,'Escalate',randomUUID()),{code:'INVALID_ROLE'});assert.throws(()=>s.setFlag('root','user','admin',true,'Bypass'),{code:'ROLE_ENDPOINT_REQUIRED'});
 const account=s.user('admin');s.changeRole('root','admin','user',account.role_revision,'Revoke',randomUUID());assert.throws(()=>s.requirePermission('admin','gallery.manage'),{code:'ADMIN_REQUIRED'});assert.equal(s.user('admin').quota_limit,3);
 assert.throws(()=>s.changeRole('root','root','user',s.user('root').role_revision,'Remove',randomUUID()),{code:'SUPER_ADMIN_PROTECTED'});
});
test('role grants are idempotent, conflict checked, audited once, and do not reset allowance',t=>{
 const s=fixture(t),key=randomUUID(),before=s.user('user');s.adjust('root','user',4,'Existing credit');
 const change=()=>s.changeRole('root','user','admin',before.role_revision,'Appoint',key);const result=change();assert.equal(result.role,'admin');assert.equal(result.quota_limit,7);assert.deepEqual(change(),result);
 assert.throws(()=>s.changeRole('root','user','admin',before.role_revision,'Different',key),{code:'IDEMPOTENCY_CONFLICT'});
 assert.throws(()=>s.changeRole('root','user','user',before.role_revision,'Stale',randomUUID()),{code:'ROLE_REVISION_CONFLICT'});
 assert.equal(s.db.prepare("SELECT count(*) n FROM audit WHERE action='role' AND actor='root' AND target='user'").get().n,1);
 // Derived access ignores a forged compatibility bit.
 s.db.prepare("UPDATE cloud_users SET admin=1 WHERE id='user'").run();assert.equal(s.user('user').role,'admin');
 s.changeRole('root','user','user',s.user('user').role_revision,'Revoke target',randomUUID());s.db.prepare("UPDATE cloud_users SET admin=1 WHERE id='user'").run();assert.equal(s.user('user').admin,0);assert.throws(()=>s.requirePermission('user','gallery.manage'),{code:'ADMIN_REQUIRED'});
 s.db.prepare("UPDATE cloud_users SET admin=1 WHERE id='root'").run();assert.equal(s.user('root').role,'super_admin');
 const fresh=person('new');assert.throws(()=>s.changeRole('root','new','admin',0,'Unverified',randomUUID()),{code:'ROLE_REVISION_CONFLICT'});
 const grant=s.changeRole('root','new','admin',0,'Verified lookup',randomUUID(),fresh);assert.equal(grant.quota_limit,3);s.ensure(fresh);assert.equal(s.user('new').quota_limit,3);
 const root=s.user('root');s.bootstrapSuperAdmin(person('admin'),'Transfer','root');assert.throws(()=>s.changeRole('root','user','user',result.role_revision,'Old root',key),{code:'SUPER_ADMIN_REQUIRED'});assert.equal(root.role,'super_admin');
});
test('legacy migration and explicit super-admin dry run preserve data and stable identity',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'roles-migrate-'));t.after(()=>rm(dir,{recursive:true,force:true}));const cloud=join(dir,'cloud.sqlite'),auth=join(dir,'auth.sqlite');
 const old=new DatabaseSync(cloud);old.exec("CREATE TABLE cloud_users(id TEXT PRIMARY KEY,email TEXT NOT NULL,name TEXT NOT NULL,admin INTEGER NOT NULL DEFAULT 0,paused INTEGER NOT NULL DEFAULT 0,quota_limit INTEGER NOT NULL);INSERT INTO cloud_users VALUES('root','nan.cao@gmail.com','Nan',1,0,8),('user','user@example.invalid','User',0,0,2)");old.close();
 const a=new DatabaseSync(auth);a.exec('CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT,name TEXT,email_verified INTEGER,verified_at INTEGER)');a.prepare('INSERT INTO users VALUES(?,?,?,?,?)').run('root','nan.cao@gmail.com','Nan',1,1);a.close();
 const bytes=await readFile(cloud);const report=initializeSuperAdmin({authPath:auth,cloudPath:cloud,email:'nan.cao@gmail.com'});assert.equal(report.applied,false);assert.equal(report.legacyRoleMigration,true);assert.deepEqual(await readFile(cloud),bytes);
 const result=initializeSuperAdmin({authPath:auth,cloudPath:cloud,email:'nan.cao@gmail.com',apply:true});assert.equal(result.role,'super_admin');
 const s=new CloudStore(cloud);t.after(()=>s.close());assert.equal(s.user('root').quota_limit,8);assert.equal(s.user('user').quota_limit,2);s.ensure({...person('root'),email:'changed@example.invalid'});assert.equal(s.user('root').role,'super_admin');assert.throws(()=>s.bootstrapSuperAdmin(person('user'),'Accidental root'),{code:'SUPER_ADMIN_EXISTS'});
 assert.equal(s.list('',0,'super_admin').length,1);assert.equal(s.db.prepare("SELECT count(*) n FROM audit WHERE action='role-migration'").get().n,1);
});
test('two connections reject stale role writes and preserve the one super administrator',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'role-concurrency-'));t.after(()=>rm(dir,{recursive:true,force:true}));const file=join(dir,'roles.sqlite'),a=new CloudStore(file),b=new CloudStore(file);t.after(()=>{a.close();b.close()});
 a.bootstrapSuperAdmin(person('root'),'Initialize');a.ensure(person('target'));const revision=b.user('target').role_revision;
 a.changeRole('root','target','admin',revision,'First grant',randomUUID());assert.throws(()=>b.changeRole('root','target','user',revision,'Stale revoke',randomUUID()),{code:'ROLE_REVISION_CONFLICT'});
 b.bootstrapSuperAdmin(person('target'),'Transfer','root');assert.throws(()=>a.changeRole('root','target','user',b.user('target').role_revision,'Old authority',randomUUID()),{code:'SUPER_ADMIN_REQUIRED'});assert.equal(a.db.prepare("SELECT count(*) n FROM cloud_users WHERE role='super_admin'").get().n,1);
});
