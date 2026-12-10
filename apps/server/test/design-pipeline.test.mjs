import sharp from 'sharp';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { plannedImages, dimensions, imageCapabilities, imageCapabilityInfo, recordSuccessfulImageSize, runDesign } from '../dist/design-pipeline.js';

const design = `# Work\n## Image: hero\n### Introduction\nOriginal hero\n### Size\n768x1024\n### Prompt\nA complete portrait image\n## Image: detail\n### Introduction\nMaterial study\n### Size\n1024x1024\n### Prompt\nClose-up of materials\n`;
test('Markdown image contract keeps independent prompts and dimensions', () => {
 assert.deepEqual(plannedImages(design), [{id:'hero',introduction:'Original hero',size:'768x1024',prompt:'A complete portrait image'},{id:'detail',introduction:'Material study',size:'1024x1024',prompt:'Close-up of materials'}]);
 assert.throws(()=>plannedImages(design.replace('Image: detail','Image: hero')), /distinct/);
 assert.throws(()=>dimensions('0x1024'), /Invalid/);
 assert.throws(()=>plannedImages('# empty'), /distinct/);
});
test('verified capabilities persist outside runs and remain scoped to model settings', async t => {
 const root = await mkdtemp(join(tmpdir(), 'dreamatic-caps-')); const old = {...process.env};
 t.after(async()=>{process.env = old; await rm(root,{recursive:true,force:true});});
 process.env.DREAMATIC_CONFIG_DIR = root;
 process.env.DREAMATIC_IMAGE_CAPABILITIES = '{"sizes":["768x1024","1024x1024"]}';
 assert.deepEqual(await imageCapabilities(), ['768x1024','1024x1024']);
 assert.deepEqual(await imageCapabilities(), ['768x1024','1024x1024']);
 assert.equal((await readdir(join(root,'cache/image-capabilities'))).length,1);
 process.env.DREAMATIC_IMAGE_MODEL = 'different-model';
 await imageCapabilities();
 assert.equal((await readdir(join(root,'cache/image-capabilities'))).length,2);
 process.env.DREAMATIC_IMAGE_CAPABILITIES = '{"sizes":["bad"]}';
 await assert.rejects(imageCapabilities(), /Invalid/);
});
test('resume without an original request fails before model calls', async t => {
 const root = await mkdtemp(join(tmpdir(),'dreamatic-resume-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 await assert.rejects(runDesign({repoRoot:root,workspaceDir:root,runId:'missing',text:'继续完成',signal:new AbortController().signal,emit(){}}),/No original request/);
});

test('Pi SDK completes four stages, reuses a valid run and recovers a changed Markdown document', async t => {
 const { createServer } = await import('node:http');
 const { readFile } = await import('node:fs/promises');
 const root = await mkdtemp(join(tmpdir(),'dreamatic-pipeline-')); const old = {...process.env};
 const editedFixture=(await sharp({create:{width:1,height:1,channels:4,background:'red'}}).png().toBuffer()).toString('base64');
 const generatedFixture=(await sharp({create:{width:1,height:1,channels:4,background:'black'}}).png().toBuffer()).toString('base64');
 const calls = [];
 let stalledPlanningCalls = 0, persistentStalls = 0;
 let shouldClarify = true;
 let truncateBuilderOnce = true, builderCorrections = 0;
 let failHtml = false, skipPlan = false, failSolutionOutput = false, imageEdits = 0, imageRequests = 0, brokenReferences = false, failHero = false, heroFailureRequests = 0, onlyMissingOnResume = false;
 const server = createServer(async (req,res) => {
  let body=''; for await(const chunk of req) body += chunk;
  if (req.url.endsWith('/images/edits')) {
   imageEdits++;
   assert.match(body, /Change the lamp finish/);
   res.setHeader('Content-Type', 'application/json');
   res.end(JSON.stringify({data:[{b64_json:editedFixture}]}));
   return;
  }
  const data = JSON.parse(body || '{}');
  if (req.method === 'GET') { res.setHeader('Content-Type','application/json'); res.end(JSON.stringify({id:'fixture',object:'model'})); return; }
  if(req.url.endsWith('/images/generations')) { imageRequests++; if(failHero && data.prompt.includes('portrait')) {heroFailureRequests++;res.writeHead(502,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'upstream unavailable'}));return;} await new Promise(resolve=>setTimeout(resolve,1000)); res.setHeader('Content-Type','application/json'); res.end(JSON.stringify({data:[{b64_json:generatedFixture}]})); return; }
  const system = data.messages.find(m=>m.role==='system')?.content || '';
  if (system.includes('You are Editor adding to an existing design')) {
   assert.ok(data.tools.some(tool => tool.function.name === 'submit_solution_append'));
   assert.ok(!data.tools.some(tool => tool.function.name === 'submit_solution_revision'));
   const submitted = data.messages.filter(message => message.role === 'tool');
   const last = submitted.at(-1);
   const accepted = JSON.stringify(last?.content ?? '').includes('Revision plan accepted');
   if (last?.tool_call_id === 'append-image-heading') assert.match(JSON.stringify(last.content), /additions line 2.*## Image:.*Move the new image specification to images/);
   if (last?.tool_call_id === 'append-video-heading') assert.match(JSON.stringify(last.content), /additions line 1.*## Showcase videos.*Remove that heading/);
   const [id, additions] = !last ? ['append-image-heading', 'Supplement\n## Image: lantern']
    : last.tool_call_id === 'append-image-heading' ? ['append-video-heading', '# Showcase videos']
    : ['append-valid', '# Supplemental concept\nA new lantern installation.'];
   const args = { additions, images: [{ id: 'lantern', introduction: 'Lantern installation', prompt: 'A lantern installation', size: '1024x1024' }] };
   const delta = accepted ? {content:'Additions submitted.'} : {tool_calls:[{index:0,id,type:'function',function:{name:'submit_solution_append',arguments:JSON.stringify(args)}}]};
   res.writeHead(200, {'Content-Type':'text/event-stream'});
   for (const choice of [{delta:{role:'assistant',...delta},finish_reason:null},{delta:{},finish_reason:accepted?'stop':'tool_calls'}]) {
    res.write(`data: ${JSON.stringify({id:'append',object:'chat.completion.chunk',created:1,model:'fixture-editor',choices:[{index:0,...choice}]})}\n\n`);
   }
   res.end('data: [DONE]\n\n');
   return;
  }
  if (system.includes('You are Editor for existing Dreamatic design versions') || system.includes('You are Editor replacing one image')) {
   assert.equal(data.model, 'fixture-editor');
   const content = data.messages.find(message => message.role === 'user').content;
   const input = JSON.parse(typeof content === 'string' ? content : content.find(block => block.type === 'text').text);
   const stall = input.request === 'Fixture: stalled revision stream' && ++stalledPlanningCalls === 1;
   const persistentStall = input.request === 'Fixture: persistently stalled revision stream';
   if (persistentStall) persistentStalls++;
   if (stall || persistentStall) {
    res.writeHead(200, {'Content-Type': 'text/event-stream', 'X-Request-Id': 'fixture-stalled-editor'});
    res.write(`data: ${JSON.stringify({id:'stalled',object:'chat.completion.chunk',created:1,model:'fixture-editor',choices:[{index:0,delta:{role:'assistant',content:'Partial response'},finish_reason:null}]})}\n\n`);
    return;
   }
   const localReplacement = input.operation === 'replace';
   if (localReplacement) {
    assert.equal(input.sources[0].target.id, 'hero');
    assert.equal(input.sources[0].design, undefined);
   }
   const submission = localReplacement ? 'submit_image_replacement' : 'submit_solution_revision';
   assert.ok(data.tools.some(tool => tool.function.name === submission));
   const results = data.messages.filter(message => message.role === 'tool');
   const invalidSchema = input.request === 'Fixture: malformed revision arguments';
   const permanentlyInvalid = input.request === 'Fixture: invalid references on every submission';
   const firstProse = !permanentlyInvalid && !invalidSchema && input.operation === 'revise' && data.messages.filter(message => message.role === 'user').length === 1 && !results.length;
   const rejected = permanentlyInvalid || (input.operation === 'revise' && !results.length && !firstProse);
   const accepted = results.some(message => JSON.stringify(message.content).includes('Revision plan accepted'));
   if (input.operation === 'revise' && results.length && !accepted && !invalidSchema) {
    assert.match(JSON.stringify(results[0].content), /unknown sourceRef/);
    assert.match(JSON.stringify(results[0].content), /v1:detail/);
   }
   const outputs = Array.from({ length: input.outputCount }, (_, index) => ({
    design: localReplacement ? '' : input.sources[0].design.replace(/^# .+$/m, `# ${input.operation} version ${index + 1}`),
    assets: ['hero', 'detail'].map(id => {
     const action = input.replacement === id ? 'edit' : input.operation === 'revise' && id === 'hero' ? 'generate' : 'reuse';
     if (action === 'generate') return { id, action };
     const source = input.sources[input.operation === 'fuse' && id === 'detail' ? 1 : 0];
     const sourceRef = rejected ? 'v1:nonexistent' : source.images?.find(image => image.id === id).sourceRef;
     return { id, action, sourceRef };
    }),
   }));
   if (input.operation === 'split') {
    for (const [index, output] of outputs.entries()) {
     output.design = output.design.replace(/^## Image: detail\n[\s\S]*?(?=^## |$(?![\s\S]))/m,
      `## Image: detail\n### Introduction\nMaterial study for branch ${index + 1}\n\n${index ? '### Size\n1x1\n### Prompt\nMisquoted prompt\n\n' : ''}`);
    }
   }
   if (input.replacement) {
    const sourcePrompt = /(^## Image: hero[\s\S]*?^### Prompt\s*\n)([\s\S]*?)(?=^#{1,3} |$(?![\s\S]))/m;
    outputs[0].design = outputs[0].design.replace(sourcePrompt, '$1Change the lamp finish\n');
   }
   const delta = firstProse || (invalidSchema && results.length) ? { content: 'Now I have a revision plan.' }
    : accepted ? { content: 'Revision plan submitted.' }
    : { tool_calls: [{ index: 0, id: rejected ? `invalid-plan-${results.length}` : 'plan', type: 'function', function: { name: submission, arguments: JSON.stringify(invalidSchema ? { outputs: 'PRIVATE_FIXTURE_PAYLOAD' } : localReplacement ? { instruction: 'Change the lamp finish' } : { outputs }) } }] };
   res.writeHead(200, {'Content-Type': 'text/event-stream'});
   for (const choice of [{delta:{role:'assistant',...delta},finish_reason:null},{delta:{},finish_reason:'content' in delta ? 'stop' : 'tool_calls'}]) {
    res.write(`data: ${JSON.stringify({id:'revision-plan',object:'chat.completion.chunk',created:1,model:'fixture-editor',choices:[{index:0,...choice}]})}\n\n`);
   }
   res.end('data: [DONE]\n\n');
   return;
  }
  const recompose = system.includes('For this revision all planned images are already delivered');
  const stage = system.includes('Understand the request') ? 'orchestrator' : system.includes('Read intent.md. Use search') ? 'researcher' : system.includes('Produce only design.md') ? 'designer' : 'builder';
  if (stage === 'designer' && JSON.stringify(data.messages).includes('/skill:pipeline-method')) assert.match(JSON.stringify(data.messages.filter(message => message.role === 'user')), /Explicit campaign anchor: copper moon/);
  else assert.doesNotMatch(JSON.stringify(data.messages), /Explicit campaign anchor: copper moon/);
  assert.match(system,/Dreamatic saves your final response/);
  assert.match(system,/Never call unavailable tools/);
  assert.ok(!data.tools.some(tool=>['write','edit'].includes(tool.function.name)));
  if (stage==='builder') {
   assert.ok(!data.tools.some(tool=>tool.function.name==='inspect_showcase_images'));
   assert.ok(data.tools.some(tool=>tool.function.name==='plan_showcase'));
   if (recompose) assert.ok(!data.tools.some(tool=>tool.function.name==='image_generate'));
   for (const message of data.messages) if (Array.isArray(message.content)) assert.ok(message.content.every(block=>block.type==='text'),'text-only provider rejects image input');
   assert.ok(JSON.stringify(data.messages).includes('Material study'),'image descriptions must reach Builder');
  }
  calls.push(stage);
  if (stage==='orchestrator' && shouldClarify) {
   shouldClarify=false;
   assert.match(system, /would significantly change the design or deliverables/);
   const askUser = data.tools.find(tool => tool.function.name === 'ask_user');
   assert.equal(askUser.function.parameters.properties.questions.maxItems, 10);
   const args={title:'Choose the intended setting',context:'This changes the design direction.',questions:[{id:'audience',header:'Audience',question:'Who is this for?',options:[{label:'Home',description:'Domestic use'},{label:'Office',description:'Workplace use'}],multiple:false,custom:true,required:true},
    ...Array.from({length:9}, (_, index) => ({header:`Detail ${index + 1}`,question:`What is your preference for detail ${index + 1}?`,required:false}))]};
   res.writeHead(200,{'Content-Type':'text/event-stream'});
   for(const choice of [{delta:{role:'assistant',tool_calls:[{index:0,id:'clarify',type:'function',function:{name:'ask_user',arguments:JSON.stringify(args)}}]},finish_reason:null},{delta:{},finish_reason:'tool_calls'}]) res.write(`data: ${JSON.stringify({id:'clarification',object:'chat.completion.chunk',created:1,model:'fixture',choices:[{index:0,...choice}]})}\n\n`);
   res.end('data: [DONE]\n\n');return;
  }

  const generationText=data.messages.find(m=>m.role==='tool' && m.tool_call_id==='generate')?.content || '';
  const appended = recompose && data.messages.some(message => message.role === 'user' && JSON.stringify(message.content).includes('lantern'));
  const imageTags=['hero','detail',...(appended ? ['lantern'] : [])].map(id=>`<img src="${generationText.match(new RegExp(id+': (dreamatic-image:[^\\s]+)'))?.[1] || 'dreamatic-image:'+id}">`).join('');
  const result = stage==='orchestrator' ? '# Aurora\nA sustainable lamp.' : stage==='researcher' ? (brokenReferences ? '# Research\nUncertain evidence [8].\n## References\n[1] Known source. https://example.org/background\n[1] Different source with the same id. URL unavailable\n' : '# Research\nBackground source: https://example.org/background\n\n## References\n[1] Supporting evidence. https://example.org/support\n[2] Background reading. https://example.org/background\n') : stage==='designer' ? (brokenReferences ? '# Concept\nUnresolved evidence [77].\n' : '')+design.replace('768x1024','1024x1024')+'\n## References\n[2] Rewritten bibliography. https://wrong.example/source\n' : recompose ? `<!doctype html><html><body><h1>Revised exhibition</h1>${imageTags}</body></html>` : "Now I will compose the complete exhibition HTML.\n\n```html\n"+`<!doctype html><html><body>${imageTags}</body></html>`+"\n```\nThe exhibition is ready.";
  const needsRead = !recompose && !data.messages.some(m=>m.role==='tool' && m.tool_call_id===`read-${stage}`);
  const classify = ['orchestrator','designer'].includes(stage) && !data.messages.some(m=>m.role==='tool' && m.tool_call_id==='classification');
  const tool = stage === 'builder' && !recompose && !data.messages.some(m=>m.role==='tool' && m.tool_call_id==='generate');
  const rejectOutput = failSolutionOutput && JSON.stringify(data.messages).includes('# split version 2');
  const plan = stage==='builder' && !JSON.stringify(data.messages).includes('Accepted exhibition direction:') && !skipPlan && !rejectOutput && !data.messages.some(m=>m.role==='tool' && m.tool_call_id==='plan');
  const toolCall=(id,name,args)=>({tool_calls:[{index:0,id,type:'function',function:{name,arguments:JSON.stringify(args)}}]});
  const delta = needsRead ? toolCall(`read-${stage}`,'read',{path:join(process.cwd(),'apps/server/prompts',`${stage}.md`)})
    : classify ? toolCall('classification','set_project_classification',{primary:stage==='designer'?'product':'visual',secondary:[]})
    : tool ? toolCall('generate','image_generate',{ids:onlyMissingOnResume?['hero']:['hero','detail']})
    : plan ? toolCall('plan','plan_showcase',{heroId:'hero',works:[{id:'hero',role:'hero',section:'Everyday light',purpose:'Introduce the concept'},{id:'detail',role:'detail',section:'Material logic',purpose:'Explain construction'},...(appended ? [{id:'lantern',role:'detail',section:'Supplement',purpose:'Show the new installation'}] : [])],direction:recompose ? '## Art direction\nA revised exhibition.' : '## Thesis\nA sustainable lamp in everyday use.\n## Art direction\nA warm light field, quiet typography and a dominant full-view hero.\n## Sequence\nHero followed by the complete detail study and concise material rationale.'})
    : {content:failHtml && recompose ? '<!doctype html><html><body>Interrupted output' : result};
  if (stage === 'builder' && typeof delta.content === 'string') {
   if (truncateBuilderOnce) { delta.content = delta.content.replace('</html>', ''); truncateBuilderOnce = false; }
   else if (JSON.stringify(data.messages).includes('Your HTML response is incomplete')) builderCorrections++;
  }
  res.writeHead(200,{'Content-Type':'text/event-stream'});
  const chunk = {id:'test',object:'chat.completion.chunk',created:1,model:'fixture',choices:[{index:0,delta:{role:'assistant',...delta},finish_reason:null}]};
  res.write(`data: ${JSON.stringify(chunk)}\n\n`);
  res.write(`data: ${JSON.stringify({...chunk,choices:[{index:0,delta:{},finish_reason:needsRead||classify||tool||plan?'tool_calls':'stop'}]})}\n\n`);
  if (recompose && !plan) res.write(`data: ${JSON.stringify({...chunk, choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }})}\n\n`);
  res.end('data: [DONE]\n\n');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{process.env=old;await new Promise(resolve=>server.close(resolve));await rm(root,{recursive:true,force:true});});
 const base=`http://127.0.0.1:${server.address().port}/v1`;
 Object.assign(process.env,{DREAMATIC_CONFIG_DIR:root,DREAMATIC_BASE_URL:base,DREAMATIC_API_KEY:'fixture',DREAMATIC_MODEL:'fixture',DREAMATIC_MODEL_EDITOR:'fixture-editor',DREAMATIC_CONTEXT_WINDOW:'32768',DREAMATIC_MAX_TOKENS:'8192',DREAMATIC_IMAGE_BASE_URL:base,DREAMATIC_IMAGE_CAPABILITIES:'',DREAMATIC_IMAGE_DEFAULT_SIZE:'1024x1024',DREAMATIC_PROVIDER_TYPE:'openai-compatible',DREAMATIC_MODEL_TOTAL_TIMEOUT_MS:'750'});
 const { mkdir, writeFile, copyFile } = await import('node:fs/promises');
 const method = join(root, 'pipeline-method'); await mkdir(join(method, 'agents'), {recursive:true});
 await writeFile(join(method, 'SKILL.md'), '---\nname: pipeline-method\ndescription: Campaign knowledge for this fixture.\n---\nExplicit campaign anchor: copper moon.');
 await writeFile(join(method, 'agents/openai.yaml'), 'policy:\n  allow_implicit_invocation: false\n');
 process.env.DREAMATIC_SKILL_PATHS = JSON.stringify({designer:[method]});
 await mkdir(join(root,'apps/server/prompts'),{recursive:true});
 for(const role of ['orchestrator','researcher','designer','builder']) await copyFile(join(process.cwd(),'apps/server/prompts',`${role}.md`),join(root,'apps/server/prompts',`${role}.md`));
 await mkdir(join(root,'runs','project'),{recursive:true});
 const emitted=[];
 const options={repoRoot:root,workspaceDir:root,runId:'project',text:'/skill:pipeline-method Design a lamp',signal:new AbortController().signal,emit(event){emitted.push(event)}};
 let pending;
 await runDesign({...options,onQuestion:request=>{pending=request;}});
 assert.equal(pending.title,'Choose the intended setting');
 assert.equal(pending.questions.length,10);
 assert.equal(pending.questions[0].options.length,2);
 assert.equal(pending.id,'clarify');
 assert.equal(JSON.parse(await readFile(join(root,'runs/project/run-state.json'),'utf8')).status,'waiting_for_user');
 assert.ok(emitted.some(item=>item.type==='workflow_event' && item.event.type==='agent_waiting'));
 assert.ok(!emitted.some(item=>item.type==='workflow_event' && item.event.type==='agent_interrupted'));
 const {workflowInventory:waitingInventory}=await import('../dist/workflow-store.js');
 const waiting=(await waitingInventory(root,'project')).find(item=>item.agent==='orchestrator');
 assert.equal(waiting.status,'waiting');
 assert.ok(!waiting.children.some(item=>item.kind==='error'));
 await runDesign({...options,text:'Home use'});
 assert.deepEqual([...new Set(calls)],['orchestrator','researcher','designer','builder']);
 assert.equal(JSON.parse(await readFile(join(root,'runs/project/brief.json'),'utf8')).title,'Work');
 assert.equal(JSON.parse(await readFile(join(root,'runs/project/brief.json'),'utf8')).classification.primary,'product');
 assert.ok(emitted.some(item=>item.type==='workflow_event' && item.event.type==='project_classified' && item.event.classification.primary==='product'));
 assert.ok(emitted.some(item=>item.type==='workflow_event' && item.event.type==='project_renamed' && item.event.title==='Work'));
 const titleIndex=emitted.findIndex(item=>item.type==='workflow_event' && item.event.type==='project_renamed' && item.event.title==='Work');
 const builderIndex=emitted.findIndex(item=>item.type==='workflow_event' && item.event.type==='agent_started' && item.event.agent==='builder');
 assert.ok(titleIndex>=0 && titleIndex<builderIndex,'final name is published before Builder starts');
 assert.equal(JSON.parse(await readFile(join(root,'runs/project/run-state.json'),'utf8')).status,'completed');
 assert.equal(builderCorrections,1,'incomplete HTML is corrected once in the same session');
 assert.ok(!(JSON.parse(await readFile(join(root,'runs/project/.builder-rejected-output.json'),'utf8')).text).includes('</html>'));
 const completionEvents=emitted.filter(item=>item.type==='workflow_event' && item.event.type==='project_completed');
 assert.equal(completionEvents.length,1);assert.equal(completionEvents[0].event.completion.deliverables.filter(item=>item.kind==='image').length,2);
 assert.equal(completionEvents[0].event.completion.unreportedImageCalls,2);
 assert.equal(JSON.parse(await readFile(join(root,'runs/project/completion-summary.json'),'utf8')).stages.length,4);

 assert.ok(!emitted.some(item=>item.type==='workflow_event' && item.event.toolName==='inspect_showcase_images'));
 const manifest=JSON.parse(await readFile(join(root,'runs/project/artifacts/artifact-manifest.json'),'utf8'));
 assert.equal(manifest.artifacts.length,2,'all images are generated and exhibited');
 const existingImages=JSON.parse(await readFile(join(root,'runs/project/artifacts/generated.json'),'utf8'));
 const oldFormat=process.env.DREAMATIC_IMAGE_SAVE_FORMAT;const beforeResumeImages=imageRequests;
 process.env.DREAMATIC_IMAGE_SAVE_FORMAT='png';
 try { await runDesign({...options,text:'继续完成'}); } finally { if(oldFormat===undefined)delete process.env.DREAMATIC_IMAGE_SAVE_FORMAT;else process.env.DREAMATIC_IMAGE_SAVE_FORMAT=oldFormat; }
 assert.equal(imageRequests,beforeResumeImages,'changing storage format must not regenerate saved images');
 assert.deepEqual(JSON.parse(await readFile(join(root,'runs/project/artifacts/generated.json'),'utf8')),existingImages,'saved JPG references and digests survive a PNG setting change');

 assert.equal(manifest.classification.primary,'product');
 assert.deepEqual(manifest.showcase.imageIds,['hero','detail']);
 assert.match(await readFile(join(root,'runs/project/showcase.md'),'utf8'),/Art direction/);
 assert.equal(manifest.showcase.works.length,2);
 const originalDesign=await readFile(join(root,'runs/project/design.md'),'utf8');
 const {listSolutionVersions, readSolutionFile} = await import('../dist/solution-versions.js');
 const {listSolutionTasks, submitSolutionTask, solutionTaskAction} = await import('../dist/solution-tasks.js');
 const [parent] = await listSolutionVersions(root, 'project');
 const taskInput = { id: 'recompose-lamp', parentId: parent.id, prompt: 'Make the exhibition quieter', operation: 'recompose' };
 const oldImageRequests = imageRequests;
 const [submitted, duplicate] = await Promise.all([
  submitSolutionTask(root, root, 'project', taskInput),
  submitSolutionTask(root, root, 'project', taskInput)
 ]);
 assert.equal(submitted.outputId, duplicate.outputId);
 await assert.rejects(submitSolutionTask(root, root, 'project', { ...taskInput, prompt: 'Different inputs' }), /different inputs/);
 async function waitForSolution(id) {
  let outcome;
  for (let attempt = 0; attempt < 100; attempt++) {
   outcome = (await listSolutionTasks(root, 'project')).find(task => task.id === id);
   if (!['running', 'waiting'].includes(outcome.status)) return outcome;
   await new Promise(resolve => setTimeout(resolve, 25));
  }
  return outcome;
 }
 const outcome = await waitForSolution(taskInput.id);
 assert.equal(outcome.status, 'succeeded', outcome.error);
 const activity = outcome.activity[0];
 assert.ok(activity.startedAt);
 assert.ok(activity.events.some(event => event.actor === 'builder' && event.label === 'plan_showcase' && event.state === 'completed'));
 assert.ok(activity.events.some(event => event.actor === 'image' && event.label === 'Reuse image'));
 assert.ok(activity.unreportedCalls > 0);
 assert.equal(activity.reportedTokens, 15);
 assert.equal(activity.reportedCalls, 1);
 assert.ok(!activity.events.some(event => event.actor === 'designer'), 'recompose skips Designer');
 const versions = await listSolutionVersions(root, 'project');
 const revision = versions.find(version => version.id === outcome.outputId);
 assert.deepEqual(revision.parentIds, [parent.id]);
 assert.equal(versions.length, 2);
 assert.equal(imageRequests, oldImageRequests);
 assert.equal(revision.files['design.md'], parent.files['design.md']);
 assert.notEqual(revision.files[revision.showcasePath], parent.files[parent.showcasePath]);
 for (const { path } of parent.images) assert.equal(revision.files[path], parent.files[path]);
 assert.match((await readSolutionFile(root, 'project', revision.id, revision.exhibitionPath)).bytes.toString(), /revised exhibition/);
 assert.equal((await solutionTaskAction(root, root, 'project', taskInput.id, 'retry')).outputId, revision.id);
 assert.equal((await listSolutionVersions(root, 'project')).length, 2);
 const retryInput = { ...taskInput, id: 'retry-recompose-lamp' };
 skipPlan = true;
 const firstAttempt = await submitSolutionTask(root, root, 'project', retryInput);
 const failed = await waitForSolution(retryInput.id);
 assert.equal(failed.status, 'failed');
 assert.match(failed.error, /did not record the exhibition direction/);
 assert.equal((await listSolutionVersions(root, 'project')).length, 2);
 skipPlan = false;
 const retried = await solutionTaskAction(root, root, 'project', retryInput.id, 'retry');
 assert.equal(retried.attempt, 2);
 assert.equal(retried.outputId, firstAttempt.outputId);
 assert.equal((await waitForSolution(retryInput.id)).status, 'succeeded');
 assert.equal((await listSolutionVersions(root, 'project')).length, 3);
 const fuseInput = { ...taskInput, id: 'fuse-lamp', operation: 'fuse', parentIds: [revision.id, parent.id], sourceNotes: ['Primary design', 'Reuse the detail image'] };
 await submitSolutionTask(root, root, 'project', fuseInput);
 const fused = await waitForSolution(fuseInput.id);
 assert.equal(fused.status, 'succeeded', fused.error);
 let currentVersions = await listSolutionVersions(root, 'project');
 assert.deepEqual(currentVersions.find(version => version.id === fused.outputId).parentIds, fuseInput.parentIds);
 const splitInput = { ...taskInput, id: 'split-lamp', operation: 'split', parentIds: [fused.outputId], outputCount: 2 };
 failSolutionOutput = true;
 await submitSolutionTask(root, root, 'project', splitInput);
 assert.equal((await waitForSolution(splitInput.id)).status, 'failed');
 assert.equal((await listSolutionVersions(root, 'project')).length, 4, 'a failed split publishes neither child');
 failSolutionOutput = false;
 await solutionTaskAction(root, root, 'project', splitInput.id, 'retry');
 const split = await waitForSolution(splitInput.id);
 assert.equal(split.status, 'succeeded', split.error);
 assert.equal(split.outputIds.length, 2);
 assert.ok(split.activity[1].events.some(event => event.label === 'Restore revision plan'));
 assert.ok(split.activity[1].events.some(event => event.label === 'Restore showcase'));
 assert.ok(!split.activity[1].events.some(event => event.actor === 'editor'));
 assert.deepEqual(split.imageProgress, { totals: { reuse: 4, edit: 0, generate: 0 }, completed: { reuse: 4, edit: 0, generate: 0 } });
 currentVersions = await listSolutionVersions(root, 'project');
 const fusedVersion = currentVersions.find(version => version.id === fused.outputId);
 const sourceDetail = plannedImages((await readSolutionFile(root, 'project', fusedVersion.id, fusedVersion.designPath)).bytes.toString()).find(image => image.id === 'detail');
 for (const [index, id] of split.outputIds.entries()) {
  const child = currentVersions.find(version => version.id === id);
  assert.deepEqual(child.parentIds, [fused.outputId]);
  assert.equal(child.exhibitionPath, 'showcase.md');
  const detail = plannedImages((await readSolutionFile(root, 'project', child.id, child.designPath)).bytes.toString()).find(image => image.id === 'detail');
  assert.deepEqual(detail, { ...sourceDetail, introduction: `Material study for branch ${index + 1}` });
  assert.equal(child.files[child.images.find(image => image.id === 'detail').path], fusedVersion.files[fusedVersion.images.find(image => image.id === 'detail').path]);
 }
 assert.ok(split.activity.flatMap(attempt => attempt.events).some(event => event.label === 'Inherited image specifications' && event.detail.includes('Output 2, image "detail"')));
 assert.equal(currentVersions.length, 6);
 process.env.DREAMATIC_IMAGE_EDIT_ENABLED = 'false';
 const disabledInput = { ...taskInput, id: 'replace-disabled', operation: 'replace', replacement: 'hero' };
 await submitSolutionTask(root, root, 'project', disabledInput);
 const disabled = await waitForSolution(disabledInput.id);
 assert.equal(disabled.status, 'failed');
 assert.match(disabled.error, /Enable image editing in Settings/);
 assert.equal(imageEdits, 0);
 process.env.DREAMATIC_IMAGE_EDIT_ENABLED = 'true';
 process.env.DREAMATIC_IMAGE_EDIT_SIZE = '1024x1024';
 const replaceInput = { ...taskInput, id: 'replace-lamp', parentId: revision.id, operation: 'replace', replacement: 'hero' };
 await submitSolutionTask(root, root, 'project', replaceInput);
 const replaced = await waitForSolution(replaceInput.id);
 assert.equal(replaced.status, 'succeeded', replaced.error);
 const child = (await listSolutionVersions(root, 'project')).find(version => version.id === replaced.outputId);
 const digestFor = (version, id) => version.files[version.images.find(image => image.id === id).path];
 assert.notEqual(digestFor(child, 'hero'), digestFor(parent, 'hero'));
 assert.equal(digestFor(child, 'detail'), digestFor(parent, 'detail'));
 assert.equal(imageEdits, 1);
 assert.equal(replaced.activity[0].events.filter(event => event.actor === 'editor' && event.label === 'Model response').length, 1);
 assert.ok(!replaced.activity[0].events.some(event => event.actor === 'builder'));
 assert.equal(imageRequests, oldImageRequests);
 const reviseInput = { ...taskInput, id: 'revise-lamp', operation: 'revise', parentIds: [split.outputIds[0]] };
 await submitSolutionTask(root, root, 'project', reviseInput);
 const revised = await waitForSolution(reviseInput.id);
 assert.equal(revised.status, 'succeeded', revised.error);
 const revisionEvents = revised.activity[0].events;
 assert.ok(revisionEvents.some(event => event.actor === 'editor' && event.label === 'Revision plan validation' && event.state === 'failed' && event.detail.includes('v1:detail')));
 assert.ok(revisionEvents.some(event => event.actor === 'editor' && event.label === 'submit_solution_revision' && event.state === 'completed'));
 assert.ok(!revisionEvents.some(event => event.actor === 'designer'));
 assert.equal(imageRequests, oldImageRequests + 1);
 const revisedVersion = (await listSolutionVersions(root, 'project')).find(version => version.id === revised.outputId);
 assert.deepEqual(revisedVersion.parentIds, [split.outputIds[0]]);
 const invalidInput = { ...taskInput, id: 'invalid-source', operation: 'revise', prompt: 'Fixture: invalid references on every submission' };
 const invalidSubmission = await submitSolutionTask(root, root, 'project', invalidInput);
 const invalid = await waitForSolution(invalidInput.id);
 assert.equal(invalid.status, 'failed');
 assert.match(invalid.error, /"detail".*unknown sourceRef.*v1:detail/);
 assert.equal(invalid.activity[0].events.filter(event => event.label === 'Revision plan validation').length, 3);
 assert.ok(!(await listSolutionVersions(root, 'project')).some(version => version.id === invalidSubmission.outputId));
 const malformedInput = { ...invalidInput, id: 'malformed-plan', prompt: 'Fixture: malformed revision arguments' };
 await submitSolutionTask(root, root, 'project', malformedInput);
 const malformed = await waitForSolution(malformedInput.id);
 assert.equal(malformed.status, 'failed');
 const malformedEvents = malformed.activity[0].events;
 assert.ok(!malformedEvents.some(event => event.label === 'Revision plan validation'));
 const diagnostic = malformedEvents.find(event => event.label === 'submit_solution_revision' && event.state === 'failed');
 assert.match(diagnostic.detail, /Validation failed.*\n[\s\S]*outputs/i);
 assert.doesNotMatch(diagnostic.detail, /Received arguments|PRIVATE_FIXTURE_PAYLOAD/);
 const stalledInput = { ...replaceInput, id: 'stalled-editor', parentId: parent.id, prompt: 'Fixture: stalled revision stream' };
 process.env.DREAMATIC_MODEL_IDLE_TIMEOUT_MS = '150';
 await submitSolutionTask(root, root, 'project', stalledInput);
 const recovered = await waitForSolution(stalledInput.id);
 assert.equal(recovered.status, 'succeeded', recovered.error);
 assert.ok(recovered.activity[0].events.some(event => event.actor === 'builder'), 'legacy showcase falls back to Builder');
 assert.equal(stalledPlanningCalls, 2, 'stalled call, then fresh plan');
 const events = recovered.activity[0].events;
 const failure = events.find(event => event.label === 'Model response' && event.state === 'failed');
 assert.match(failure.detail, /Timeout phase: idle.*Provider request ID: fixture-stalled-editor.*Last HTTP stream chunk: \d{4}-/);
 assert.equal(events.filter(event => event.label === 'Retry revision planning').length, 1);
 assert.equal(imageEdits, 2, 'only the successful planning attempt applies the image edit');
 const persistentInput = { ...stalledInput, id: 'persistent-stall', prompt: 'Fixture: persistently stalled revision stream' };
 await submitSolutionTask(root, root, 'project', persistentInput);
 const persistentFailure = await waitForSolution(persistentInput.id);
 delete process.env.DREAMATIC_MODEL_IDLE_TIMEOUT_MS;
 assert.equal(persistentFailure.status, 'failed');
 assert.equal(persistentFailure.error, 'Model response timeout (idle)');
 assert.equal(persistentStalls, 2);
 assert.equal(imageEdits, 2, 'failed planning never applies an image edit');
 const appendInput = { ...taskInput, id: 'append-lantern', operation: 'append', prompt: 'Add a lantern installation' };
 const beforeAppend = imageRequests;
 skipPlan = true;
 await submitSolutionTask(root, root, 'project', appendInput);
 const failedAppend = await waitForSolution(appendInput.id);
 assert.equal(failedAppend.status, 'failed');
 assert.equal(imageRequests, beforeAppend + 1);
 skipPlan = false;
 await solutionTaskAction(root, root, 'project', appendInput.id, 'retry');

 const appendedSolution = await waitForSolution(appendInput.id);
 assert.equal(appendedSolution.status, 'succeeded', appendedSolution.error);
 await assert.rejects(readdir(join(root, 'runs/project/solution-tasks/.checkpoints', appendInput.id)), { code: 'ENOENT' });
 assert.ok(appendedSolution.activity[1].events.some(event => event.label === 'Restore image' && event.detail === 'lantern'));
 assert.ok(!appendedSolution.activity[1].events.some(event => event.actor === 'editor'));
 assert.equal(imageRequests, beforeAppend + 1);
 assert.equal(imageEdits, 2);
 const appendedVersion = (await listSolutionVersions(root, 'project')).find(version => version.id === appendedSolution.outputId);
 const originalMarkdown = (await readSolutionFile(root, 'project', parent.id, parent.designPath)).bytes;
 const appendedMarkdown = (await readSolutionFile(root, 'project', appendedVersion.id, appendedVersion.designPath)).bytes;
 assert.deepEqual(appendedMarkdown.subarray(0, originalMarkdown.length), originalMarkdown);
 assert.match(appendedMarkdown.subarray(originalMarkdown.length).toString(), /^## Supplemental concept$/m);
 assert.match(appendedMarkdown.toString(), /## Image: lantern/);
 for (const image of parent.images) assert.equal(appendedVersion.files[image.path], parent.files[image.path]);
 const directionInput = { ...taskInput, id: 'restore-direction' };
 failHtml = true;
 await submitSolutionTask(root, root, 'project', directionInput);
 const failedHtml = await waitForSolution(directionInput.id);
 assert.equal(failedHtml.status, 'failed');
 assert.ok(failedHtml.activity[0].events.some(event => event.label === 'plan_showcase' && event.state === 'completed'));
 failHtml = false;
 await solutionTaskAction(root, root, 'project', directionInput.id, 'retry');
 const restoredDirection = await waitForSolution(directionInput.id);
 assert.equal(restoredDirection.status, 'succeeded', restoredDirection.error);
 assert.ok(restoredDirection.activity[1].events.some(event => event.label === 'Restore exhibition direction'));
 assert.ok(!restoredDirection.activity[1].events.some(event => event.label === 'plan_showcase'));
 const cancelInput = { ...taskInput, id: 'cancel-revision', operation: 'revise' };
 const cancellable = await submitSolutionTask(root, root, 'project', cancelInput);
 await solutionTaskAction(root, root, 'project', cancelInput.id, 'cancel');
 const cancelled = await waitForSolution(cancelInput.id);
 assert.equal(cancelled.status, 'cancelled');
 assert.ok(!(await listSolutionVersions(root, 'project')).some(version => version.id === cancellable.outputId));



 assert.match(originalDesign,/\[2\] Background reading/,'research entries are copied rather than rewritten by Designer');
 assert.match(originalDesign,/\[1\] Supporting evidence/,'all research entries are included even if Designer omitted them');
 assert.ok(!originalDesign.includes('https://wrong.example/source'));
 assert.match(JSON.parse(await readFile(join(root,'runs/project/.design-draft.json'),'utf8')).text,/https:\/\/wrong\.example\/source/,'raw draft remains unchanged for audit and recovery');
 const firstDesignerFinish=emitted.find(item=>item.type==='workflow_event' && item.event.type==='agent_finished' && item.event.agent==='designer');
 assert.match(firstDesignerFinish.event.output,/Citation note:.*\[2\]/);
 assert.ok(!emitted.some(item=>item.type==='workflow_event' && item.event.type==='agent_interrupted'));

 assert.equal(((await readFile(join(root,'runs/project/final/00-index.html'),'utf8')).match(/<img /g)||[]).length,2);
 assert.ok((await readFile(join(root,'runs/project/final/00-index.html'),'utf8')).startsWith('<!doctype html>'));
 assert.match(JSON.parse(await readFile(join(root,'runs/project/.builder-output.json'),'utf8')).text,/Now I will compose/);
 assert.ok(!(await readFile(join(root,'runs/project/final/00-index.html'),'utf8')).includes('dreamatic-image:'));
 const {prepareProjectExport}=await import('../dist/project-export.js');
 const {promisify}=await import('node:util');const {execFile}=await import('node:child_process');
 const archive=await prepareProjectExport(root,'project');
 try {
  const {stdout}=await promisify(execFile)('unzip',['-p',archive.path,'project/artifacts/00-gallery.html']);
  assert.ok(!stdout.includes('dreamatic-image:'));assert.ok(!stdout.includes('../artifacts/'));
  for(const item of manifest.artifacts)assert.ok(stdout.includes('./'+item.path.slice('artifacts/'.length)));
 } finally {await archive.cleanup();}


 const { workflowInventory } = await import('../dist/workflow-store.js');
 const restored = await workflowInventory(root, 'project');
 const progressEvents=emitted.filter(item=>item.type==='workflow_event' && item.event.type==='agent_progress');
 assert.ok(progressEvents.length>=4);
 for(const item of progressEvents) {
   assert.ok(item.event.agent && item.event.invocationId);
   assert.ok(item.event.output.length<=1200);
 }

 for (const role of ['orchestrator','researcher','designer','builder']) {
   const raw = emitted.filter(item=>item.type==='agent_event' && item.agent===role && item.event.type==='tool_execution_start');
   assert.ok(raw.some(item=>item.event.toolName==='read'), `${role} must emit attributed read events`);
   assert.ok(raw.every(item=>typeof item.invocationId==='string'));
   const parent=restored.findLast(item=>item.agent===role);
   assert.ok(parent.children.some(item=>item.tool==='read' && item.actor.toLowerCase()===role));
   assert.equal(parent.children.filter(item=>item.id===`read-${role}`).length,1);
   assert.ok(emitted.some(item=>item.type==='workflow_event' && item.event.type==='tool_finished' && item.event.agent===role));
   const saved=emitted.find(item=>item.type==='workflow_event' && item.event.type==='agent_finished' && item.event.agent===role);
   assert.match(saved.event.output,/Completed and saved:/);
   assert.ok(saved.event.artifactRefs[0].startsWith('runs/project/'));
   const file=saved.event.artifactRefs[0].replace('runs/project/','');
   assert.ok((await readFile(join(root,'runs/project',file),'utf8')).length>0);

 }
 const imageUpdates=emitted.filter(item=>item.type==='workflow_event' && item.event.type==='agent_progress' && item.event.imageItems);
 assert.ok(imageUpdates.some(item=>Object.values(item.event.imageItems).some(image=>image.state==='generating')));
 const savedImages=imageUpdates.at(-1).event.imageItems;
 assert.equal(Object.values(savedImages).filter(image=>image.ok).length,2);
 assert.ok(Object.values(savedImages).every(image=>image.durationMs>=1000 && image.reused===false));
 const imageToolFinish=emitted.findIndex(item=>item.type==='workflow_event' && item.event.type==='tool_finished' && item.event.toolName==='image_generate');
 assert.ok(emitted.findIndex(item=>item.type==='workflow_event' && item.event.imageItems && Object.values(item.event.imageItems).some(image=>image.ok))<imageToolFinish);
 const count=calls.length;
 await runDesign({...options,text:'继续完成'}); assert.equal(calls.length,count);
 assert.equal(emitted.filter(item=>item.type==='workflow_event' && item.event.type==='project_completed').length,1,'completed resume must not emit duplicate summaries');
 const checkpointPath=join(root,'runs/project/pipeline-state.json');
 const checkpoint=JSON.parse(await readFile(checkpointPath,'utf8'));
 // Simulate an older successful checkpoint made before the delivery-policy update.
 const {setting}=await import('../dist/design-pipeline.js');
 const {createHash}=await import('node:crypto');const hash=value=>createHash('sha256').update(value).digest('hex');
 const oldInstruction=await readFile(join(root,'apps/server/prompts/orchestrator.md'),'utf8');
 const legacyValues=[checkpoint.request,hash(JSON.stringify([])),[],oldInstruction,...['DREAMATIC_MODEL_ORCHESTRATOR','DREAMATIC_MODEL','DREAMATIC_BASE_URL','DREAMATIC_MODEL_CAPABILITIES','DREAMATIC_IMAGE_MODEL','DREAMATIC_IMAGE_BASE_URL','DREAMATIC_IMAGE_DEFAULT_SIZE','DREAMATIC_IMAGE_CAPABILITIES','DREAMATIC_PROVIDER_TYPE','DREAMATIC_THINKING_LEVEL_ORCHESTRATOR'].map(setting)];
 checkpoint.completed.orchestrator=hash(hash(JSON.stringify(legacyValues))+await readFile(join(root,'runs/project/intent.md'),'utf8'));
 for(const role of ['orchestrator','researcher','designer','builder']) {
   const path=join(root,'apps/server/prompts',`${role}.md`);
   await writeFile(path,(await readFile(path,'utf8'))+'\nMaintenance: Dreamatic handles persistence.\n');
 }

 // Simulate the old citation failure: complete saved draft, no Designer/Builder checkpoint.
 delete checkpoint.completed.designer;delete checkpoint.completed.builder;
 await writeFile(checkpointPath,JSON.stringify(checkpoint));
 await rm(join(root,'runs/project/design.md'));
 const beforeRecovery=calls.length;
 await runDesign({...options,text:'继续完成'});
 assert.ok(!calls.slice(beforeRecovery).some(role=>['orchestrator','researcher','designer'].includes(role)),'prompt maintenance and legacy checkpoint migration must reuse valid upstream stages and draft');
 assert.ok(JSON.parse(await readFile(checkpointPath,'utf8')).completed.orchestrator.startsWith('v2:'));
 assert.equal(await readFile(join(root,'runs/project/design.md'),'utf8'),originalDesign,'resume must preserve the exact design and two planned images');
 assert.ok(emitted.some(item=>item.type==='workflow_event' && item.event.type==='agent_finished' && item.event.agent==='designer' && item.event.output.includes('revalidated draft') && item.event.output.includes('Citation note:')));


 assert.ok((await readFile(join(root,'runs/project/design.md'),'utf8')).includes('## Image: hero'));
 const interrupted=JSON.parse(await readFile(checkpointPath,'utf8'));
 delete interrupted.completed.designer;delete interrupted.completed.builder;
 await writeFile(checkpointPath,JSON.stringify(interrupted));
 await rm(join(root,'runs/project/.design-draft.json'));
 const beforeDesigner=calls.length;
 await runDesign({...options,text:'继续完成'});
 assert.equal(calls[beforeDesigner],'designer','unfinished Designer must resume directly after prompt maintenance');
 assert.ok(!calls.slice(beforeDesigner).some(role=>role==='orchestrator'||role==='researcher'));


 // A typo in a saved Builder draft is repaired locally without any new model calls.
 const localCount=calls.length, generatedCount=imageRequests;
 let retryCheckpoint=JSON.parse(await readFile(checkpointPath,'utf8'));delete retryCheckpoint.completed.builder;
 await writeFile(checkpointPath,JSON.stringify(retryCheckpoint));
 const generated=JSON.parse(await readFile(join(root,'runs/project/artifacts/generated.json'),'utf8'));
 assert.match(generated.hero.path,/\.jpg$/);assert.equal((await sharp(await readFile(join(root,'runs/project',generated.hero.path))).metadata()).format,'jpeg');
 const rawBuilder=JSON.parse(await readFile(join(root,'runs/project/.builder-output.json'),'utf8'));
 const expected='../'+generated.hero.path, typo=expected.replace(/([a-f0-9]{12})(\.(?:png|jpg))$/,(_,hash,extension)=>hash.slice(0,8)+hash.slice(9)+extension);
 rawBuilder.text=rawBuilder.text.replace('dreamatic-image:hero',typo);
 await writeFile(join(root,'runs/project/.builder-output.json'),JSON.stringify(rawBuilder));
 await runDesign({...options,text:'继续完成'});
 assert.equal(calls.length,localCount,'valid saved HTML and direction must not restart a model session');assert.equal(imageRequests,generatedCount);
 assert.match(await readFile(join(root,'runs/project/final/00-index.html'),'utf8'),new RegExp(generated.hero.path.replaceAll('.','\\.')));
 assert.equal(JSON.parse(await readFile(join(root,'runs/project/.builder-delivery.json'),'utf8')).repairs[0].from,typo);
 assert.equal(JSON.parse(await readFile(join(root,'runs/project/.builder-output.json'),'utf8')).text,rawBuilder.text,'raw model output is retained');
 // Without any matching saved direction, the plan gate remains mandatory.
 const beforeMissingPlan=calls.length;
 const savedPage=await readFile(join(root,'runs/project/final/00-index.html'),'utf8');
 retryCheckpoint=JSON.parse(await readFile(checkpointPath,'utf8'));delete retryCheckpoint.completed.builder;
 await writeFile(checkpointPath,JSON.stringify(retryCheckpoint));
 await rm(join(root,'runs/project/.builder-output.json'));await rm(join(root,'runs/project/.showcase-direction.json'));
 skipPlan=true;
 await assert.rejects(runDesign({...options,text:'继续完成'}),/Record the exhibition direction/);
 assert.equal(await readFile(join(root,'runs/project/final/00-index.html'),'utf8'),savedPage);
 skipPlan=false;
 await runDesign({...options,text:'继续完成'});
 assert.ok(calls.slice(beforeMissingPlan).every(role=>role==='builder'));
 assert.equal(imageRequests,generatedCount,'resume must reuse all matching generated images');
 assert.equal(JSON.parse(await readFile(join(root,'runs/project/run-state.json'),'utf8')).status,'completed');

 brokenReferences=true;
 const beforeAdvisory=emitted.length;
 await writeFile(join(root,'runs/project/research.md'),'# Changed evidence');
 await runDesign({...options,text:'继续完成'});
 assert.ok(calls.length>count);
 assert.ok(calls.slice(beforeRecovery).includes('researcher'));
 assert.equal(JSON.parse(await readFile(join(root,'runs/project/run-state.json'),'utf8')).status,'completed');
 assert.ok(!emitted.slice(beforeAdvisory).some(item=>item.type==='workflow_event' && item.event.type==='agent_interrupted'));
 const report=JSON.parse(await readFile(join(root,'runs/project/.citation-report.json'),'utf8'));
 assert.ok(report.researcher.issues.length && report.designer.issues.length);
 const advisoryDesign=await readFile(join(root,'runs/project/design.md'),'utf8');
 assert.match(advisoryDesign,/## Citation verification/);
 assert.match(advisoryDesign,/Unresolved evidence \[77\]/);
 assert.ok(emitted.slice(beforeAdvisory).some(item=>item.type==='workflow_event' && item.event.type==='agent_finished' && item.event.output.includes('workflow continues')));
 const advisoryCheckpoint=JSON.parse(await readFile(checkpointPath,'utf8'));
 delete advisoryCheckpoint.completed.designer;delete advisoryCheckpoint.completed.builder;
 await writeFile(checkpointPath,JSON.stringify(advisoryCheckpoint));
 await rm(join(root,'runs/project/design.md'));
 const callsBeforeAdvisoryRecovery=calls.length;
 await runDesign({...options,text:'继续完成'});
 assert.equal(calls.length,callsBeforeAdvisoryRecovery,'citation problems must not force model calls on draft recovery');
 assert.equal(await readFile(join(root,'runs/project/design.md'),'utf8'),advisoryDesign);
 const advisoryWorkflow=await workflowInventory(root,'project');
 assert.equal(advisoryWorkflow.filter(node=>node.id==='project-citations-designer').length,1);
 assert.equal(advisoryWorkflow.find(node=>node.id==='project-citations-designer').kind,'message');
 assert.match(advisoryWorkflow.find(node=>node.id==='project-citations-designer').detail,/workflow will continue/);
 assert.equal(JSON.parse(await readFile(join(root,'runs/project/run-state.json'),'utf8')).status,'completed');

 // An exhausted first image must not discard or prevent subsequent successful work.
 failHero=true;process.env.DREAMATIC_IMAGE_RETRY_ATTEMPTS='2';process.env.DREAMATIC_IMAGE_CONCURRENCY='1';
 const beforeImagePause=emitted.length;
 await runDesign({...options,runId:'image-retry',text:'Design another lamp'});
 const retryRoot=join(root,'runs/image-retry');
 const paused=JSON.parse(await readFile(join(retryRoot,'run-state.json'),'utf8'));
 assert.equal(paused.status,'waiting_for_images');assert.equal(heroFailureRequests,2);
 const receipt=JSON.parse(await readFile(join(retryRoot,'.image-generation-state.json'),'utf8'));
 assert.deepEqual(receipt.saved,['detail']);assert.deepEqual(receipt.missing,['hero']);
 assert.equal(receipt.failed[0].attempts,2);assert.equal(receipt.failed[0].error.code,'HTTP_502');
 const pauseEvents=emitted.slice(beforeImagePause).filter(item=>item.type==='workflow_event').map(item=>item.event);
 assert.ok(!pauseEvents.some(event=>event.type==='agent_interrupted'));
 assert.ok(!pauseEvents.some(event=>event.type==='tool_started'&&event.toolName==='plan_showcase'));
 assert.match(pauseEvents.find(event=>event.type==='agent_waiting').output,/1\/2 images saved/);
 const toolReceipt=pauseEvents.find(event=>event.type==='tool_finished'&&event.toolName==='image_generate');
 assert.equal(toolReceipt.isError,false);assert.match(toolReceipt.output,/HTTP_502/);assert.match(toolReceipt.output,/dreamatic-image:detail/);
 const pausedWorkflow=await workflowInventory(root,'image-retry');
 assert.equal(pausedWorkflow.find(node=>node.id==='image-retry-image-generation').kind,'message');
 assert.equal(pausedWorkflow.findLast(node=>node.agent==='builder').status,'waiting');
 assert.equal(pausedWorkflow.findLast(node=>node.agent==='builder').waitReason,'images');
 const beforeImageResume=calls.length,requestsBeforeResume=imageRequests,eventsBeforeImageResume=emitted.length;
 // Old v2 checkpoints and image records must survive a service switch, not only new runs.
 const stableDesign=await readFile(join(retryRoot,'design.md'),'utf8');
 const stableRecords=JSON.parse(await readFile(join(retryRoot,'artifacts/generated.json'),'utf8'));
 const stableDetail=await readFile(join(retryRoot,stableRecords.detail.path));
 delete stableRecords.detail.planSignature;
 await writeFile(join(retryRoot,'artifacts/generated.json'),JSON.stringify(stableRecords));
 const oldDesignerOutput=JSON.parse(await readFile(join(retryRoot,'.designer-output.json'),'utf8'));
 const oldCheckpoint=JSON.parse(await readFile(join(retryRoot,'pipeline-state.json'),'utf8'));
 const legacyFingerprint=hash('old-config-dependent-designer');
 oldDesignerOutput.fingerprint=legacyFingerprint;
 oldCheckpoint.completed.designer=`v2:${hash(legacyFingerprint+stableDesign)}`;
 await writeFile(join(retryRoot,'.designer-output.json'),JSON.stringify(oldDesignerOutput));
 await writeFile(join(retryRoot,'pipeline-state.json'),JSON.stringify(oldCheckpoint));
 process.env.DREAMATIC_IMAGE_BASE_URL=process.env.DREAMATIC_BASE_URL+'/new-image-service';
 process.env.DREAMATIC_IMAGE_MODEL='replacement-image-model';
 process.env.DREAMATIC_IMAGE_GENERATION_ENDPOINT=process.env.DREAMATIC_IMAGE_BASE_URL+'/images/generations';
 process.env.DREAMATIC_VIDEO_POLL_MS='6000';process.env.DREAMATIC_VIDEO_MODEL='replacement-video-model';
 failHero=false;onlyMissingOnResume=true;
 // Exercise the actual cloud SessionRegistry continuation after administrator review.
 const {CloudStore}=await import('../dist/cloud-store.js');const {cloudContext}=await import('../dist/cloud-policy.js');const {SessionRegistry}=await import('../dist/session-registry.js');const {imageRecovery}=await import('../dist/cloud-recovery.js');
 const quota=new CloudStore(':memory:',1),cloudUser={id:'recovery-user',email:'recovery@example.com',name:'Recovery'};t.after(()=>quota.close());quota.ensure(cloudUser);
 const registry=new SessionRegistry(root,root);await registry.initialize();t.after(()=>registry.dispose());const session=await registry.create('Retry saved images','image-retry');
 const original=quota.reserve(cloudUser.id,'session','image-retry',session.id+':first',{text:'original'},'original');quota.settle(original.operation.id,'review');
 assert.deepEqual(await imageRecovery(root,quota.operation(original.operation.id)),{saved:1,missing:1});
 await assert.rejects(cloudContext.run({store:quota,user:cloudUser,key:'blocked'},()=>registry.execute(session.id,'image-retry','继续完成',options.emit)),{code:'RECOVERY_REQUIRED'});
 quota.resolveReview(original.operation.id,'waiting','admin','Provider confirms previous requests ended');
 await cloudContext.run({store:quota,user:cloudUser,key:'resume'},()=>registry.execute(session.id,'image-retry','继续完成',options.emit));
 assert.equal(quota.operation(original.operation.id).state,'succeeded');assert.equal(quota.user(cloudUser.id).quota_used,1);assert.equal(quota.user(cloudUser.id).quota_reserved,0);
 const beforeReplay=imageRequests;await cloudContext.run({store:quota,user:cloudUser,key:'resume'},()=>registry.execute(session.id,'image-retry','继续完成',options.emit));assert.equal(imageRequests,beforeReplay);

 const otherSession=await registry.create('Other session','image-retry');await assert.rejects(cloudContext.run({store:quota,user:cloudUser,key:'resume'},()=>registry.execute(otherSession.id,'image-retry','继续完成',options.emit)),{code:'IDEMPOTENCY_CONFLICT'});
 assert.equal(await readFile(join(retryRoot,'design.md'),'utf8'),stableDesign,'API changes must not rewrite the completed design');
 const resumedRecords=JSON.parse(await readFile(join(retryRoot,'artifacts/generated.json'),'utf8'));
 assert.equal(resumedRecords.detail.path,stableRecords.detail.path);
 assert.deepEqual(await readFile(join(retryRoot,resumedRecords.detail.path)),stableDetail);
 assert.ok(resumedRecords.detail.planSignature,'legacy successes acquire content provenance');

 assert.ok(calls.slice(beforeImageResume).every(role=>role==='builder'));
 assert.equal(imageRequests,requestsBeforeResume+1,'only the missing image may call the provider');
 assert.ok(emitted.slice(eventsBeforeImageResume).some(item=>item.type==='workflow_event' && item.event.imageItems?.hero?.state==='generating' && item.event.imageItems?.detail?.state==='saved' && item.event.imageItems.detail.reused),'progress must show saved works even if the tool requests only missing ids');
 assert.equal(JSON.parse(await readFile(join(retryRoot,'run-state.json'),'utf8')).status,'completed');
 const resumedWorkflow=await workflowInventory(root,'image-retry');
 assert.equal(resumedWorkflow.filter(node=>node.id==='image-retry-image-generation').length,1);
 assert.match(resumedWorkflow.find(node=>node.id==='image-retry-image-generation').detail,/All 2 design images/);

});

test('IEEE citations reject missing entries and unresearched sources', async () => {
 const { validateCitations } = await import('../dist/design-pipeline.js');
 validateCitations('Original work', '');
 validateCitations('Material [1].\n## References\n[1] A. Author, "Title," 2026. https://example.org/source', 'https://example.org/source');
 assert.throws(()=>validateCitations('Material [2]', ''), /Missing IEEE/);
 assert.throws(()=>validateCitations('Material [1]\n## References\n[1] Unknown https://example.org/missing', ''), /traceable/);
});

test('optional metadata falls back to unverified budget and only accepted generation sizes enter cache', async t => {
 const root = await mkdtemp(join(tmpdir(),'dreamatic-optional-metadata-'));
 const old = {...process.env}; const original = globalThis.fetch;
 t.after(async()=>{process.env=old;globalThis.fetch=original;await rm(root,{recursive:true,force:true});});
 Object.assign(process.env,{DREAMATIC_CONFIG_DIR:root,DREAMATIC_IMAGE_MODEL:'metadata-free',DREAMATIC_IMAGE_CAPABILITIES:'',DREAMATIC_IMAGE_DEFAULT_SIZE:'768x512'});
 for (const response of [new Response(JSON.stringify({id:'metadata-free',object:'model'})),new Response('Not found',{status:404}),new Response('Unauthorized',{status:401}),new Response('<html>proxy error</html>'),new Response(JSON.stringify({supported_sizes:['bad']}))]) {
   globalThis.fetch=async()=>response;
   assert.deepEqual(await imageCapabilityInfo(),{sizes:['768x512'],source:'budget',verified:false});
   assert.deepEqual(await readdir(join(root,'cache/image-capabilities')),[]);
 }
 globalThis.fetch=async()=>{throw new TypeError('metadata unavailable');};
 assert.equal((await imageCapabilityInfo()).verified,false);
 await Promise.all([recordSuccessfulImageSize('768x512'),recordSuccessfulImageSize('512x768')]);
 let calls=0;globalThis.fetch=async()=>{calls++;throw new Error('must use cache');};
 const info=await imageCapabilityInfo();
 assert.equal(calls,0);assert.equal(info.source,'generation');assert.equal(info.verified,true);
 assert.deepEqual(new Set(info.sizes),new Set(['768x512','512x768']));
 process.env.DREAMATIC_IMAGE_MODEL='another-model';
 assert.equal((await imageCapabilityInfo()).verified,false);
 const controller=new AbortController();controller.abort();
 await assert.rejects(imageCapabilityInfo(controller.signal),/abort/i);
});

test('references may appear between design sections with citations both before and after', async () => {
 const {validateCitations}=await import('../dist/design-pipeline.js');
 const refs='## References\n[1] Author. https://example.org/one\n[2] Author.\n https://example.org/two\n';
 const first='# Design\nConcept [1].\n',last='## Image: products\n### Introduction\nMaterials [2].\n';
 const research='https://example.org/one https://example.org/two';
 for (const doc of [refs+first+last,first+refs+last,first+last+refs]) validateCitations(doc,research);
 assert.deepEqual(validateCitations(first+refs+'## Uncited section',research).unusedReferences,[2]);
 assert.throws(()=>validateCitations(first+last+refs+'[2] Duplicate https://example.org/two',research),/Duplicate/);
});

test('IEEE adjacent, grouped and ranged citations are checked without counting reference definitions or code', async()=>{
 const {validateCitations}=await import('../dist/design-pipeline.js');
 const references='\n## References\n'+Array.from({length:5},(_,i)=>`[${i+1}] Author. https://example.org/${i+1}`).join('\n');
 const research=references;
 for (const citations of ['[1][2][3][4][5]','[1, 2, 3, 4, 5]','[1]–[5]','[1]-[5]','[1–3, 4, 5]','[1, 2-5]']) validateCitations('# Design\n'+citations+references,research);
 assert.throws(()=>validateCitations('[1]–[6]'+references,research),/Missing IEEE reference \[6\]/);
 assert.throws(()=>validateCitations('[5]–[1]'+references,research),/Invalid IEEE citation range/);
 assert.deepEqual(validateCitations('`[2]`\n```md\n[3]\n```\n[1]'+references,research).unusedReferences,[2,3,4,5]);
 assert.throws(()=>validateCitations('[0]'+references,research),/Invalid IEEE reference number/);
});

test('system saving publishes exact content atomically and preserves existing data on failure', async t=>{
 const {saveStageOutput}=await import('../dist/design-pipeline.js');
 const {readFile,writeFile,mkdir}=await import('node:fs/promises');
 const root=await mkdtemp(join(tmpdir(),'dreamatic-save-output-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const path=join(root,'research.md');
 await writeFile(path,'Prior valid report');
 await assert.rejects(saveStageOutput(path,''),/empty/);
 assert.equal(await readFile(path,'utf8'),'Prior valid report');
 const content='# Research\n\n完整研究报告\n';
 await saveStageOutput(path,content);
 assert.equal(await readFile(path,'utf8'),content);
 const directory=join(root,'design.md');await mkdir(directory);await writeFile(join(directory,'preserved'),'keep');
 await assert.rejects(saveStageOutput(directory,'New design'),/Failed to save/);
 assert.equal(await readFile(join(directory,'preserved'),'utf8'),'keep');
 assert.ok(!(await readdir(root)).some(name=>name.endsWith('.tmp')));
});

test('resume inputs ignore prompt maintenance but track request, attachments and upstream changes',async t=>{
 const {stageFingerprint}=await import('../dist/design-pipeline.js');
 const old={...process.env};t.after(()=>{process.env=old;});
 const baseline=stageFingerprint('researcher','Brief',[],['Intent'],'Original role instructions');
 assert.equal(stageFingerprint('researcher','Brief',[],['Intent'],'Updated save instructions'),baseline);
 assert.notEqual(stageFingerprint('researcher','New brief',[],['Intent'],'Original role instructions'),baseline);
 assert.notEqual(stageFingerprint('researcher','Brief',[{data:'new',mimeType:'image/png'}],['Intent'],'Original role instructions'),baseline);
 assert.notEqual(stageFingerprint('researcher','Brief',[],['New intent'],'Original role instructions'),baseline);
 const design=stageFingerprint('designer','Brief',[],['Intent','Research'],'Role');
 process.env.DREAMATIC_IMAGE_DEFAULT_SIZE='512x512';
 assert.equal(stageFingerprint('researcher','Brief',[],['Intent'],'Role'),baseline,'image budget changes should not repeat research');
 assert.equal(stageFingerprint('designer','Brief',[],['Intent','Research'],'Role'),design,'budget changes must preserve the approved design; execution validates only missing work');
});
