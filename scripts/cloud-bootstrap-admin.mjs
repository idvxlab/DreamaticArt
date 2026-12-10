import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {CloudStore} from '../apps/server/dist/cloud-store.js';

export function bootstrapAdmin({authPath,cloudPath,email,apply=false}) {
 const normalized=String(email??'').trim().toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized))throw new Error('A valid existing account email is required');
 const auth=new DatabaseSync(resolve(authPath),{readOnly:true});let user;
 try {
  user=auth.prepare('SELECT id,email,name,email_verified,verified_at FROM users WHERE lower(email)=?').get(normalized);
  if(!user)throw new Error('Target account does not exist; register and verify it on Cloud first');
  if(!user.email_verified || !user.verified_at)throw new Error('Target account must be email-verified before administrative authorization');
 }finally{auth.close();}
 if(!apply)return {id:user.id,email:user.email,verified:true,applied:false};
 const store=new CloudStore(resolve(cloudPath));
 try {
  const account=store.ensure({id:user.id,email:user.email,name:user.name});
  if(!account.admin)store.setFlag('operator',user.id,'admin',true,'Explicit user authorization: production administrator bootstrap');
  return {id:user.id,email:user.email,verified:true,applied:true,admin:1,quota_limit:store.user(user.id).quota_limit};
 }finally{store.close();}
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [authPath,cloudPath,email,flag]=process.argv.slice(2);
 if(!authPath || !cloudPath || !email || flag && flag!=='--apply')throw new Error('Usage: node scripts/cloud-bootstrap-admin.mjs AUTH_SQLITE ART_SQLITE EMAIL [--apply]');
 console.log(JSON.stringify(bootstrapAdmin({authPath,cloudPath,email,apply:flag==='--apply'})));
}
