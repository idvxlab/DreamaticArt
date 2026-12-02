import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {stageFingerprint} from '../dist/design-pipeline.js';
import {imagePlanSignature,reusableImage,historicalStageMatches} from '../dist/design-reuse.js';
const hash=v=>createHash('sha256').update(v).digest('hex');
test('stage content identity ignores execution settings but tracks request, attachments and upstream documents',()=>{
 const old={...process.env};try{
 const input=['designer','a design',[],['intent','research'],'instructions'];const before=stageFingerprint(...input);
 for(const key of ['DREAMATIC_IMAGE_MODEL','DREAMATIC_IMAGE_BASE_URL','DREAMATIC_IMAGE_GENERATION_ENDPOINT','DREAMATIC_IMAGE_DEFAULT_SIZE','DREAMATIC_VIDEO_MODEL','DREAMATIC_VIDEO_BASE_URL','DREAMATIC_VIDEO_POLL_MS','DREAMATIC_API_KEY'])process.env[key]='changed';
 assert.equal(stageFingerprint(...input),before);
 assert.notEqual(stageFingerprint('designer','revised',[],['intent','research'],''),before);
 assert.notEqual(stageFingerprint('designer','a design',[{data:'changed'}],['intent','research'],''),before);
 assert.notEqual(stageFingerprint('designer','a design',[],['intent','changed'],''),before);
 }finally{process.env=old;}
});
test('image reuse requires matching content and digest; custom edits, unsafe files and unproven legacy records are rejected',async t=>{
 const root=await mkdtemp(join(tmpdir(),'dreamatic-reuse-'));t.after(()=>rm(root,{recursive:true,force:true}));await mkdir(join(root,'artifacts'));
 const image={id:'hero',size:'1024x1024',prompt:'A red house',introduction:'Hero'};
 await writeFile(join(root,'artifacts/hero.png'),'original');
 const record={path:'artifacts/hero.png',digest:hash('original'),signature:'old-service-signature',planSignature:imagePlanSignature(image)};
 assert.equal(await reusableImage(root,image,record,new Map()),true);
 assert.equal(await reusableImage(root,{...image,introduction:'Updated caption'},record,new Map()),true);
 assert.equal(await reusableImage(root,{...image,prompt:'A blue house'},record,new Map()),false);
 assert.equal(await reusableImage(root,{...image,size:'512x512'},record,new Map()),false);
 assert.equal(await reusableImage(root,image,{...record,kind:'video'},new Map()),false);
 assert.equal(await reusableImage(root,image,{...record,path:'../outside.png'},new Map()),false);
 const legacy={...record};delete legacy.planSignature;
 assert.equal(await reusableImage(root,image,legacy,new Map()),false);
 assert.equal(await reusableImage(root,image,legacy,new Map([['hero',{signature:imagePlanSignature(image),at:Date.now()}]])),true);
 await writeFile(join(root,'artifacts/hero.png'),'corrupted');assert.equal(await reusableImage(root,image,record,new Map()),false);
});
test('historical checkpoint migration verifies the same request, upstream text, attachments and actual completed output',async t=>{
 const root=await mkdtemp(join(tmpdir(),'dreamatic-stage-reuse-'));t.after(()=>rm(root,{recursive:true,force:true}));await mkdir(join(root,'sessions/designer'),{recursive:true});
 const user={role:'user',content:[{type:'text',text:'User request:\nDesign\n\n--- intent.md ---\nIntent\n\n--- research.md ---\nResearch\n\nOld API configuration'},{type:'image',data:'image',mimeType:'image/png'}]};
 const assistant={role:'assistant',stopReason:'stop',content:[{type:'text',text:'Completed design'}]};
 await writeFile(join(root,'sessions/designer/old.jsonl'),[user,assistant].map(message=>JSON.stringify({message})).join('\n'));
 const args=[root,'designer','Design',[{data:'image',mimeType:'image/png'}],['Intent','Research'],'Completed design'];
 assert.equal(await historicalStageMatches(...args),true);
 assert.equal(await historicalStageMatches(root,'designer','Changed',args[3],args[4],args[5]),false);
 assert.equal(await historicalStageMatches(root,'designer','Design',[],args[4],args[5]),false);
 assert.equal(await historicalStageMatches(root,'designer','Design',args[3],['Intent','Changed'],args[5]),false);
 assert.equal(await historicalStageMatches(...args.slice(0,5),'Tampered design'),false);
});
