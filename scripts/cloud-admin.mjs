import { CloudStore } from '../apps/server/dist/cloud-store.js';
import { resolve } from 'node:path';
// Explicit paths prevent accidentally modifying another installation.
const [database,command,id,value,...reasonParts]=process.argv.slice(2);
if(!database || !command){console.error('Usage: node scripts/cloud-admin.mjs /absolute/cloud.sqlite list | admin USER_ID true|false REASON | quota USER_ID DELTA REASON');process.exit(1);}
const store=new CloudStore(resolve(database));
try {
 if(command==='list')console.log(JSON.stringify(store.list('',0),null,2));
 else if(command==='admin' && ['true','false'].includes(value))console.log(store.setFlag('operator',id,'admin',value==='true',reasonParts.join(' ')));
 else if(command==='quota')console.log(store.adjust('operator',id,Number(value),reasonParts.join(' ')));
 else throw new Error('Invalid command');
} finally {store.close();}
