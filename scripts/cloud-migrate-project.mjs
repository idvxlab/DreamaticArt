import {cp,lstat,mkdir,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {CloudStore} from '../apps/server/dist/cloud-store.js';
import {safeCloudPath,tenantDirectory} from '../apps/server/dist/cloud-policy.js';
const [workspaceArg,userId,projectId,apply]=process.argv.slice(2);
if(!workspaceArg||!userId||!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(projectId??''))throw new Error('Usage: node scripts/cloud-migrate-project.mjs WORKSPACE USER_ID PROJECT_ID [--apply] (services must be stopped)');
const workspace=resolve(workspaceArg),store=new CloudStore(join(workspace,'cloud.sqlite'));
try {
 store.user(userId);
 const source=join(workspace,'runs',projectId),targetRoot=tenantDirectory(workspace,userId),target=join(targetRoot,'runs',projectId);
 await safeCloudPath(workspace,source);await safeCloudPath(workspace,targetRoot);
 await readFile(join(source,'run-state.json'));
 const sessions=await readFile(join(workspace,'sessions/registry.json'),'utf8').then(JSON.parse).catch(e=>{if(e.code==='ENOENT')return [];throw e;});
 console.log(JSON.stringify({source,target,sessionCount:sessions.filter(s=>s.projectId===projectId).length,apply:apply==='--apply'}));
 if(apply==='--apply'){
  await mkdir(join(targetRoot,'runs'),{recursive:true,mode:0o700});await mkdir(join(targetRoot,'sessions'),{recursive:true,mode:0o700});
  const receipt=join(targetRoot,`.migration-${projectId}.json`);
  const previous=await readFile(receipt,'utf8').then(JSON.parse).catch(e=>{if(e.code==='ENOENT')return undefined;throw e;});
  if(previous?.source===source){console.log('Already migrated');process.exitCode=0;}
  else {
   if(await lstat(target).then(()=>true).catch(e=>{if(e.code==='ENOENT')return false;throw e;}))throw new Error('Destination exists; inspect previous migration before retrying');
   const staging=target+'.'+randomUUID()+'.migration';
   try {
    await cp(source,staging,{recursive:true,errorOnExist:true,force:false,filter:async path=>{if((await lstat(path)).isSymbolicLink())throw new Error('Migration refuses symbolic links');return true;}});
    const registryPath=join(targetRoot,'sessions/registry.json'),registry=await readFile(registryPath,'utf8').then(JSON.parse).catch(e=>{if(e.code==='ENOENT')return [];throw e;});
    for(const session of sessions.filter(s=>s.projectId===projectId)){
     const existing=registry.find(s=>s.id===session.id);if(existing&&existing.projectId!==projectId)throw new Error('Session ID conflict');
     if(!existing)registry.push({...session,running:false});
    }
    const temp=registryPath+'.tmp';await writeFile(temp,JSON.stringify(registry,null,2),{mode:0o600});await rename(temp,registryPath);
    await rename(staging,target);await writeFile(receipt,JSON.stringify({source,target,at:new Date().toISOString()}),{mode:0o600});
    store.audit('operator','migrate',projectId,null,userId,'Explicit historical project assignment');
   }finally{await rm(staging,{recursive:true,force:true});}
  }
 }
}finally{store.close();}
