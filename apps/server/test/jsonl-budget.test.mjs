import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,writeFile,appendFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {indexedJsonl} from '../dist/jsonl-index.js';

test('over-budget histories remain complete and subsequent edits are not stale',async t=>{
 const root=await mkdtemp(join(tmpdir(),'jsonl-budget-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const path=join(root,'bus.jsonl');const row={id:'large',text:'a '.repeat(9*1024*1024)};
 await writeFile(path,JSON.stringify(row)+'\n');
 const first=await indexedJsonl(path);assert.equal(first.rows[0].text.length,row.text.length);
 const second=await indexedJsonl(path);assert.notEqual(second.rows,first.rows,'oversized index must not remain cached');
 await appendFile(path,JSON.stringify({id:'next',text:'next'})+'\n');
 assert.equal((await indexedJsonl(path)).rows.length,2);
 await writeFile(path,JSON.stringify({id:'replacement'})+'\n');
 assert.equal((await indexedJsonl(path)).rows[0].id,'replacement');
});
