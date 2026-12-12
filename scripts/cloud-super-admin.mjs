import {DatabaseSync} from 'node:sqlite';
import {existsSync} from 'node:fs';
import {resolve,isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import {CloudStore} from '../apps/server/dist/cloud-store.js';

// Offline operator command. A dry run opens only read-only databases.
export function initializeSuperAdmin({authPath,cloudPath,email,apply=false,transferFrom,reason='Explicit operator authorization of the verified super administrator'}) {
 const normalized=String(email??'').trim().toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized))throw Error('Supply the email of an existing verified account');
 const auth=new DatabaseSync(resolve(authPath),{readOnly:true});let user;
 try{user=auth.prepare('SELECT id,email,name,email_verified,verified_at FROM users WHERE lower(email)=?').get(normalized)}finally{auth.close()}
 if(!user?.email_verified||!user.verified_at)throw Error('Existing email-verified account required');
 let current,roles=[],legacy=false;
 if(existsSync(cloudPath)){
  const db=new DatabaseSync(resolve(cloudPath),{readOnly:true});
  try{
   const columns=db.prepare('PRAGMA table_info(cloud_users)').all();legacy=!columns.some(c=>c.name==='role');
   if(columns.length){roles=db.prepare(legacy?"SELECT CASE WHEN admin=1 THEN 'admin' ELSE 'user' END role,count(*) count FROM cloud_users GROUP BY admin":"SELECT role,count(*) count FROM cloud_users GROUP BY role").all();if(!legacy)current=db.prepare("SELECT id FROM cloud_users WHERE role='super_admin'").get()?.id;}
  }finally{db.close()}
 }
 if(current&&current!==user.id&&transferFrom!==current)throw Error('A super administrator already exists. An explicit --transfer-from USER_ID is required');
 if(transferFrom&&current!==transferFrom)throw Error('The expected current super administrator does not match');
 const report={applied:false,target:{id:user.id,email:user.email},previousSuperAdmin:current??null,legacyRoleMigration:legacy,roleCountsBefore:roles,changes:'Existing admins retain business access; model configuration and role management require super_admin. Quotas and projects are unchanged.'};
 if(!apply)return report;
 const store=new CloudStore(resolve(cloudPath));try{const result=store.bootstrapSuperAdmin(user,reason,transferFrom);return {...report,applied:true,role:result.role,roleRevision:result.role_revision}}finally{store.close()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [authPath,cloudPath,email,...flags]=process.argv.slice(2);
 if(!authPath||!cloudPath||!email||!isAbsolute(authPath)||!isAbsolute(cloudPath))throw Error('Usage: node scripts/cloud-super-admin.mjs AUTH_DB ART_DB EMAIL [--apply] [--transfer-from USER_ID]');
 for(let i=0;i<flags.length;i++){if(flags[i]==='--apply')continue;if(flags[i]==='--transfer-from'&&flags[++i])continue;throw Error('Invalid flags')}
 const i=flags.indexOf('--transfer-from');console.log(JSON.stringify(initializeSuperAdmin({authPath,cloudPath,email,apply:flags.includes('--apply'),transferFrom:i>=0?flags[i+1]:undefined}),null,2));
}
