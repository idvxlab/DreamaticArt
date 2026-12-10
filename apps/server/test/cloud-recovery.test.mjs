import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,symlink,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {imageRecovery} from '../dist/cloud-recovery.js';
test('only persisted paused session images are eligible, with counts instead of user content',async t=>{
 const root=await mkdtemp(join(tmpdir(),'dreamatic-image-recovery-'));t.after(()=>rm(root,{recursive:true,force:true}));const run=join(root,'runs','project');await mkdir(run,{recursive:true});
 const op={kind:'session',project:'project',state:'review'};
 await writeFile(join(run,'run-state.json'),JSON.stringify({status:'waiting_for_images'}));
 await writeFile(join(run,'.image-generation-state.json'),JSON.stringify({saved:['a','b'],missing:['c'],prompt:'Private content'}));
 assert.deepEqual(await imageRecovery(root,op),{saved:2,missing:1});
 assert.equal(await imageRecovery(root,{...op,kind:'editor'}),undefined);assert.equal(await imageRecovery(root,{...op,state:'running'}),undefined);assert.equal(await imageRecovery(root,{...op,project:'../outside'}),undefined);
 await writeFile(join(run,'run-state.json'),JSON.stringify({status:'completed'}));assert.equal(await imageRecovery(root,op),undefined);
 await writeFile(join(run,'run-state.json'),JSON.stringify({status:'waiting_for_images'}));
 await writeFile(join(run,'.image-generation-state.json'),'invalid json');assert.equal(await imageRecovery(root,op),undefined);
 await rm(join(run,'.image-generation-state.json'));await writeFile(join(root,'outside.json'),JSON.stringify({saved:['a'],missing:['b']}));await symlink(join(root,'outside.json'),join(run,'.image-generation-state.json'));assert.equal(await imageRecovery(root,op),undefined);
});
