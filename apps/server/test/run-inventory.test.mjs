import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runInventory} from '../dist/run-store.js';

test('overlapping inventories share work without retaining stale results or crossing tenant/options boundaries',async t=>{
 const root=await mkdtemp(join(tmpdir(),'inventory-policy-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const userA=join(root,'a'),userB=join(root,'b');
 for(const [workspace,title] of [[userA,'User A'],[userB,'User B']]){
  const run=join(workspace,'runs','project');await mkdir(join(run,'artifacts'),{recursive:true});
  await writeFile(join(run,'brief.json'),JSON.stringify({title,sessionId:'s'}));
  await writeFile(join(run,'notes.md'),'private note');
  await writeFile(join(run,'artifacts','image.jpg'),'image');
 }
 const [a,shared,b,detail]=await Promise.all([runInventory(userA,{summary:true}),runInventory(userA,{summary:true}),runInventory(userB,{summary:true}),runInventory(userA,{runId:'project'})]);
 assert.equal(a,shared);assert.equal(a[0].title,'User A');assert.equal(b[0].title,'User B');
 assert.deepEqual(a[0].documents,[]);assert.ok(detail[0].documents.includes('notes.md'));assert.equal(a[0].assetCount,1);
 await writeFile(join(userA,'runs','project','project-display.json'),JSON.stringify({title:'Changed'}));
 const updated=await runInventory(userA,{summary:true});assert.notEqual(updated,a);assert.equal(updated[0].title,'Changed');
 assert.deepEqual(await runInventory(userA,{runId:'missing'}),[]);
});

test('summary file counts expire while detailed files and titles remain live',async t=>{
 const root=await mkdtemp(join(tmpdir(),'inventory-summary-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const run=join(root,'runs','project');await mkdir(join(run,'artifacts'),{recursive:true});
 await writeFile(join(run,'brief.json'),JSON.stringify({title:'Initial',sessionId:'s'}));
 await writeFile(join(run,'artifacts','one.jpg'),'image');
 assert.equal((await runInventory(root,{summary:true}))[0].assetCount,1);
 await writeFile(join(run,'artifacts','two.jpg'),'image');
 await writeFile(join(run,'project-display.json'),JSON.stringify({title:'Updated'}));
 const summary=(await runInventory(root,{summary:true}))[0];assert.equal(summary.title,'Updated');assert.equal(summary.assetCount,1);
 assert.equal((await runInventory(root,{runId:'project'}))[0].assetCount,2);
 const original=Date.now;t.mock.method(Date,'now',()=>original()+6000);
 assert.equal((await runInventory(root,{summary:true}))[0].assetCount,2);
});
