import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,mkdir,readFile,writeFile,rm,readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mediaCommand,inspectVideo,localVideoEdit,videoPoster } from '../dist/video-media.js';
import { plannedWorks,plannedVideos,validateVideoPlan } from '../dist/design-videos.js';
import { videoSettings, videoContext } from '../dist/video-config.js';
import { generatePlannedVideo } from '../dist/video-generation.js';
import { generateVideo,videoHash } from '../dist/video-tasks.js';
import { submitEditorTask,waitEditorTask } from '../dist/editor.js';
import { validateShowcaseDirection,resolveShowcaseImages,validateVersionShowcaseResources } from '../dist/showcase.js';
import { publishSolutionBatch,listSolutionVersions,readSolutionFile } from '../dist/solution-versions.js';
const video=(id='motion',references=[])=>`# Work\n\n## Video: ${id}\n### Title\nMotion\n### Introduction\nShow changing light [1].\n### Parameters\n${JSON.stringify({duration:5,ratio:'16:9',resolution:'720p',mode:references.length?'image':'text',references,audio:false})}\n### Prompt\nLight moves slowly across a wall; fixed camera, hold at end.\n`;
const image='## Image: still\n### Introduction\nBase\n### Size\n320x240\n### Prompt\nA quiet room.\n';
const env={DREAMATIC_VIDEO_ENABLED:'true',DREAMATIC_VIDEO_API_KEY:'secret',DREAMATIC_VIDEO_MODEL:'fixture',DREAMATIC_VIDEO_BASE_URL:'https://provider.example/api/v3',DREAMATIC_VIDEO_POLL_MS:'1'};
async function fixture(t){const workspace=await mkdtemp(join(tmpdir(),'dreamatic-video-test-'));t.after(()=>rm(workspace,{recursive:true,force:true}));const root=join(workspace,'runs/demo');await mkdir(join(root,'artifacts'),{recursive:true});const path=join(root,'artifacts/input.mp4');await mediaCommand('ffmpeg',['-v','error','-y','-f','lavfi','-i','color=c=blue:s=320x240:r=12','-f','lavfi','-i','sine=frequency=440:sample_rate=44100','-t','2','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-shortest',path]);return{workspace,root,path,bytes:await readFile(path)};}
test('mixed and pure-video plans preserve image contracts, enforce IDs, references and scoped capabilities',()=>{
 assert.equal(plannedWorks(video()).length,1);assert.equal(plannedVideos(video())[0].duration,5);
 assert.equal(plannedWorks(`${image}\n${video('motion',['still'])}`).length,2);
 assert.throws(()=>plannedWorks(`${image}\n${video('still')}`),/distinct/);
 assert.throws(()=>plannedWorks(video('motion',['absent'])),/reference/);
 assert.throws(()=>validateVideoPlan(video()),/Configure/);
 validateVideoPlan(video(),env);
 assert.throws(()=>validateVideoPlan(video('motion',['still'])+'\n'+image,env),/unverified/);
 const scoped=JSON.stringify({baseUrl:env.DREAMATIC_VIDEO_BASE_URL,model:'fixture',capabilities:{imageToVideo:true,durations:[5]}});
 validateVideoPlan(image+'\n'+video('motion',['still']),{...env,DREAMATIC_VIDEO_CAPABILITIES:scoped});
 assert.deepEqual(videoSettings({...env,DREAMATIC_VIDEO_MODEL:'other',DREAMATIC_VIDEO_CAPABILITIES:scoped}).capabilities,{});
 assert.throws(()=>validateVideoPlan(video(),{...env,DREAMATIC_VIDEO_MAX_TOTAL_SECONDS:'4'}),/budget/);
});
test('native processing decodes real media, trims, mutes and changes cover without overwriting source',async t=>{
 const f=await fixture(t),source=await inspectVideo(f.path);assert.equal(source.audio,true);
 const muted=await localVideoEdit(f.bytes,{operation:'mute'},new AbortController().signal);assert.equal(muted.metadata.audio,false);
 const trimmed=await localVideoEdit(f.bytes,{operation:'trim',start:.25,end:1.25},new AbortController().signal);assert.ok(Math.abs(trimmed.metadata.duration-1)<.15);
 const covered=await localVideoEdit(f.bytes,{operation:'cover',coverTime:1},new AbortController().signal);assert.deepEqual(covered.bytes,f.bytes);assert.ok(covered.poster.length>100);
 await assert.rejects(localVideoEdit(f.bytes,{operation:'trim',start:1,end:3},new AbortController().signal),/outside/);
 assert.deepEqual(await readFile(f.path),f.bytes);
});
test('Editor accepts video commands, persists a new asset and supports chained video edits',async t=>{
 const f=await fixture(t);await submitEditorTask(f.workspace,'demo',{id:'mute',source:'canvas',prompt:'/mute',inputIds:['artifacts/input.mp4']},false,{});
 const muted=await waitEditorTask(f.workspace,'demo','mute');assert.equal(muted.status,'succeeded',muted.error);assert.equal(muted.output.kind,'mp4');assert.notEqual(muted.output.id,'artifacts/input.mp4');
 await submitEditorTask(f.workspace,'demo',{id:'cover',source:'canvas',prompt:'/cover 0.5',inputIds:[muted.output.id]},false,{});
 const covered=await waitEditorTask(f.workspace,'demo','cover');assert.equal(covered.status,'succeeded',covered.error);assert.deepEqual(covered.upstreamTaskIds,['mute']);
 const receipt=JSON.parse(await readFile(join(f.root,'inputs/media-edits',`${covered.recordId}.json`),'utf8'));assert.equal(receipt.executor,'cover');assert.ok(receipt.posterId);
 assert.match(await readFile(join(f.root,'context/edit.md'),'utf8'),/video_edit/);
});
test('Seedance mock persists remote ID, downloads without credentials, validates local media and reuses success',async t=>{
 const f=await fixture(t),original=globalThis.fetch;let posts=0,gets=0,downloads=0;
 t.after(()=>{globalThis.fetch=original;});
 globalThis.fetch=async(url,options={})=>{
  const target=String(url);
  if(target==='https://8.8.8.8/result.mp4'){downloads++;assert.equal(options.headers,undefined);return new Response(f.bytes);}
  assert.equal(options.headers.Authorization,'Bearer secret');
  if(options.method==='POST'){posts++;return Response.json({id:'remote-one'});}
  gets++;return Response.json({status:'succeeded',content:{video_url:'https://8.8.8.8/result.mp4'}});
 };
 const options={root:f.root,id:'motion',request:{content:[{type:'text',text:'Move slowly'}],duration:2},env,signal:new AbortController().signal};
 const result=await generateVideo(options);assert.equal(result.status,'succeeded');assert.equal(result.metadata.width,320);assert.ok(result.posterPath);
 await generateVideo(options);assert.equal(posts,1);assert.equal(downloads,1);
 // Damage a downloaded file: recover with GET against saved remoteId, never POST.
 await writeFile(join(f.root,result.path),'broken');await generateVideo(options);assert.equal(posts,1);assert.equal(downloads,2);assert.equal(gets,2);
});
test('unknown submission never automatically resubmits; download failures resume same remote task',async t=>{
 const f=await fixture(t),original=globalThis.fetch;t.after(()=>{globalThis.fetch=original;});let posts=0;
 globalThis.fetch=async()=>{posts++;throw new TypeError('network error');};
 const options={root:f.root,id:'unknown',request:{content:[]},env,signal:new AbortController().signal};
 await assert.rejects(generateVideo(options),/network error/);await assert.rejects(generateVideo(options),/unknown/);assert.equal(posts,1);
 const record=JSON.parse(await readFile(join(f.root,'video-tasks',(await readdir(join(f.root,'video-tasks')))[0]),'utf8'));assert.equal(record.status,'unknown');
 let download=false;
 globalThis.fetch=async(url,opts={})=>{if(opts.method==='POST'){posts++;return Response.json({id:'existing'});}if(String(url).startsWith('https://8.8.8.8')){if(!download)throw new Error('download interrupted');return new Response(f.bytes);}return Response.json({status:'succeeded',content:{video_url:'https://8.8.8.8/result.mp4'}});};
 const next={...options,id:'download'};await assert.rejects(generateVideo(next),/download interrupted/);download=true;await generateVideo(next);assert.equal(posts,2);
});
test('pure-video showcase and atomic version retain poster, video and complete file digests',async t=>{
 const f=await fixture(t),posterPath='artifacts/input-poster.jpg';await videoPoster(f.path,join(f.root,posterPath));
 const generated={motion:{kind:'video',path:'artifacts/input.mp4',digest:videoHash(f.bytes),posterPath,posterDigest:videoHash(await readFile(join(f.root,posterPath)))}};
 const direction=validateShowcaseDirection({heroId:'motion',works:[{id:'motion',role:'hero',section:'Motion',purpose:'Show change'}],markdown:'A temporal opening.'},[{id:'motion'}],generated);
 const bound=await resolveShowcaseImages(f.root,'<!doctype html><html><body><video controls src="dreamatic-image:motion"></video></body></html>',direction,generated);assert.match(bound.html,/poster="..\/artifacts\/input-poster.jpg"/);validateVersionShowcaseResources(bound.html,generated);
 const id='a'.repeat(64);await mkdir(join(f.root,'solution-versions'));await publishSolutionBatch({workspace:f.workspace,runId:'demo',parents:[],taskId:'task',outputIds:[id],deliveries:[{staging:f.root,designText:video(),html:bound.html,direction,generated}],signal:new AbortController().signal});
 const versions=await listSolutionVersions(f.workspace,'demo');const version=versions.find(v=>v.id===id);assert.equal(version.images.length,0);assert.equal(version.videos.length,1);assert.equal(version.coverPath,posterPath);assert.ok(version.files[posterPath]);
 assert.deepEqual((await readSolutionFile(f.workspace,'demo',id,'artifacts/input.mp4')).bytes,f.bytes);
});
test('remote cancellation is confirmed independently and private download URLs are rejected',async t=>{
 const f=await fixture(t),original=globalThis.fetch;t.after(()=>{globalThis.fetch=original;});let deletes=0;
 const controller=new AbortController();
 globalThis.fetch=async(url,opts={})=>{if(opts.method==='POST')return Response.json({id:'cancel-me'});if(opts.method==='DELETE'){deletes++;return new Response(null,{status:204});}return Response.json({status:'queued'});};
 await assert.rejects(generateVideo({root:f.root,id:'cancel',request:{content:[]},env,signal:controller.signal,onUpdate:task=>{if(task.remoteId&&task.status==='queued')controller.abort();}}));
 const records=await readdir(join(f.root,'video-tasks'));const record=JSON.parse(await readFile(join(f.root,'video-tasks',records[0]),'utf8'));assert.equal(record.remoteCancel,'confirmed');assert.equal(record.status,'cancelled');assert.equal(deletes,1);
 globalThis.fetch=async(url,opts={})=>opts.method==='POST'?Response.json({id:'private'}):Response.json({status:'succeeded',content:{video_url:'https://127.0.0.1/private.mp4'}});
 await assert.rejects(generateVideo({root:f.root,id:'private',request:{content:[]},env,signal:new AbortController().signal}),/Private/);
});
test('Pi workflow delivers a pure-video design through Builder and snapshots its video cover',async t=>{
 const {createServer}=await import('node:http');const {runDesign}=await import('../dist/design-pipeline.js');
 const f=await fixture(t),old={...process.env},original=globalThis.fetch;t.after(()=>{process.env=old;globalThis.fetch=original;});
 await mediaCommand('ffmpeg',['-v','error','-y','-f','lavfi','-i','color=c=blue:s=960x720:r=12','-t','2','-c:v','libx264','-pix_fmt','yuv420p',f.path]);const bytes=await readFile(f.path);
 const design=video().replace('"duration":5','"duration":2').replace('"ratio":"16:9"','"ratio":"4:3"');let submissions=0;
 const server=createServer(async(req,res)=>{
  let body='';for await(const chunk of req)body+=chunk;
  if(req.url.includes('/contents/generations/tasks')){res.setHeader('Content-Type','application/json');if(req.method==='POST'){submissions++;res.end(JSON.stringify({id:'workflow-video'}));}else res.end(JSON.stringify({status:'succeeded',content:{video_url:'https://8.8.8.8/workflow.mp4'}}));return;}
  const data=JSON.parse(body),tools=data.tools?.map(t=>t.function.name)??[];
  let delta;
  const call=(id,name,args)=>({tool_calls:[{index:0,id,type:'function',function:{name,arguments:JSON.stringify(args)}}]});
  if(tools.includes('plan_showcase')){
   const ids=data.messages.filter(m=>m.role==='tool').map(m=>m.tool_call_id);
   delta=tools.includes('video_generate')&&!ids.includes('video')?call('video','video_generate',{ids:['motion']}):!ids.includes('showcase')?call('showcase','plan_showcase',{heroId:'motion',works:[{id:'motion',role:'hero',section:'Motion',purpose:'Show changing light'}],direction:'A temporal opening with full-width video.'}):{content:'<!doctype html><html><head><meta name="viewport" content="width=device-width"></head><body><h1>Work</h1><video controls preload="metadata" src="dreamatic-image:motion"></video></body></html>'};
  }else if(tools.includes('ask_user'))delta={content:'# Intent\nA short silent video about changing light.'};
  else if(tools.includes('search'))delta={content:'# Research\nOriginal visual study.'};
  else delta={content:design.replace(' [1]','')};
  res.setHeader('Content-Type','text/event-stream');const chunk={id:'fixture',object:'chat.completion.chunk',created:1,model:'fixture',choices:[{index:0,delta:{role:'assistant',...delta},finish_reason:null}]};
  res.write(`data: ${JSON.stringify(chunk)}\n\n`);res.write(`data: ${JSON.stringify({...chunk,choices:[{index:0,delta:{},finish_reason:delta.tool_calls?'tool_calls':'stop'}]})}\n\n`);res.end('data: [DONE]\n\n');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>{server.closeAllConnections();return new Promise(resolve=>server.close(resolve));});
 const base=`http://127.0.0.1:${server.address().port}/v1`;
 Object.assign(process.env,{DREAMATIC_BASE_URL:base,DREAMATIC_API_KEY:'fixture',DREAMATIC_MODEL:'fixture',DREAMATIC_CONTEXT_WINDOW:'32768',DREAMATIC_MAX_TOKENS:'8192',DREAMATIC_PROVIDER_TYPE:'openai-compatible',DREAMATIC_IMAGE_CAPABILITIES:'{"sizes":["1024x1024"]}',DREAMATIC_CONFIG_DIR:f.workspace,DREAMATIC_VIDEO_ENABLED:'true',DREAMATIC_VIDEO_BASE_URL:base,DREAMATIC_VIDEO_MODEL:'fixture-video',DREAMATIC_VIDEO_API_KEY:'video-only',DREAMATIC_VIDEO_POLL_MS:'1'});
 globalThis.fetch=async(url,opts)=>String(url).startsWith('https://8.8.8.8')?new Response(bytes):original(url,opts);
 const events=[];
 await runDesign({repoRoot:process.cwd(),workspaceDir:f.workspace,runId:'demo',text:'Design a short silent video',signal:new AbortController().signal,emit(event){events.push(event);}});
 const updates=events.map(row=>row.event??row).filter(event=>event.videoItems);
 assert.ok(updates.length>0);assert.ok(updates.every(event=>event.toolCallId==='video'&&event.videoTotal===1));
 for(const state of ['queued','submitting','downloading','saved'])assert.ok(updates.some(event=>event.videoItems.motion.state===state),state);
 const {workflowInventory}=await import('../dist/workflow-store.js');
 const history=await workflowInventory(f.workspace,'demo');
 const recordedVideo=history.flatMap(event=>[event,...(event.children??[])]).find(event=>event.videoProgress);
 assert.equal(recordedVideo.videoProgress.items.motion.state,'saved','reloaded history preserves video completion');
 const versions=await listSolutionVersions(f.workspace,'demo');assert.equal(submissions,1);assert.equal(versions.length,1);assert.equal(versions[0].images.length,0);assert.equal(versions[0].videos.length,1);assert.match(versions[0].coverPath,/-poster.jpg$/);assert.ok(versions[0].files[versions[0].coverPath]);
 const html=(await readSolutionFile(f.workspace,'demo',versions[0].id,versions[0].showcasePath)).bytes.toString();assert.match(html,/<video controls/);assert.match(html,/poster=/);const completion=JSON.parse(await readFile(join(f.root,'completion-summary.json'),'utf8'));assert.equal(completion.deliverables.filter(d=>d.kind==='video').length,1);
 const {buildSolutionRevision}=await import('../dist/solution-revision.js');
 const revised=await buildSolutionRevision({repoRoot:process.cwd(),workspace:f.workspace,staging:join(f.root,'revision-test'),parents:[versions[0]],operation:'recompose',request:'Only reorder the video showcase',outputCount:1,sourceNotes:[''],signal:new AbortController().signal,progress:async()=>{}});
 assert.equal(submissions,1,'recompose never regenerates the video');assert.deepEqual(await readFile(join(revised[0].staging,revised[0].generated.motion.path)),bytes);assert.ok(revised[0].generated.motion.posterPath);assert.match(revised[0].html,/poster=/);
});


test('New API envelope/status aliases and video request contract match the supplied documentation', async t => {
 const {normalizeVideoTask,videoRequest,videoEndpoint}=await import('../dist/video-protocol.js');
 for(const [raw,state] of [['submitted','queued'],['PENDING','queued'],['NOT_START','queued'],['IN_PROGRESS','running'],['SUCCESS','succeeded'],['SUCCEED','succeeded'],['COMPLETED','succeeded'],['FAILURE','failed'],['ERROR','failed']]) assert.equal(normalizeVideoTask({data:{status:raw}}).state,state);
 const result=normalizeVideoTask({code:0,data:{task_id:'remote',status:'SUCCESS',progress:'100%',data:{content:{video_url:'https://8.8.8.8/official.mp4'}},result_url:'https://8.8.8.8/proxy.mp4'}});
 assert.equal(result.url,'https://8.8.8.8/official.mp4');assert.equal(result.progress,100);assert.equal(result.id,'remote');
 assert.equal(normalizeVideoTask({status:'IN_PROGRESS',progress:'unknown'}).progress,undefined);
 const request={content:[{type:'text',text:'Move slowly'},{type:'image_url',image_url:{url:'https://example.org/start.jpg'},role:'first_frame'}],duration:5,ratio:'adaptive',resolution:'720p',generate_audio:false};
 assert.deepEqual(videoRequest(request,'fixture','newapi-video'),{model:'fixture',prompt:'Move slowly',images:['https://example.org/start.jpg'],duration:5,metadata:{ratio:'adaptive',resolution:'720p',generate_audio:false}});
 assert.equal(videoEndpoint('https://example.org/v1/','newapi-video'),'https://example.org/v1/video/generations');
});
test('New API polling survives submitted and IN_PROGRESS, unwraps SUCCESS and never duplicates submission',async t=>{
 const f=await fixture(t),original=globalThis.fetch;t.after(()=>{globalThis.fetch=original;});let posts=0,gets=0;const updates=[];
 globalThis.fetch=async(url,opts={})=>{
  if(String(url)==='https://8.8.8.8/newapi.mp4')return new Response(f.bytes);
  assert.match(String(url),/\/v1\/video\/generations/);
  if(opts.method==='POST'){posts++;const body=JSON.parse(opts.body);assert.equal(body.prompt,'Move slowly');assert.equal(body.content,undefined);assert.equal(body.metadata.resolution,'720p');return Response.json({data:{task_id:'newapi-job',status:'queued'}});}
  gets++;if(gets===1)return Response.json({data:{status:'submitted',progress:'0%'}});if(gets===2)return Response.json({data:{status:'IN_PROGRESS',progress:'50%'}});return Response.json({code:0,data:{status:'SUCCESS',progress:'100%',data:{content:{video_url:'https://8.8.8.8/newapi.mp4'}}}});
 };
 const options={root:f.root,id:'relay',request:{content:[{type:'text',text:'Move slowly'}],duration:2,resolution:'720p'},env:{...env,DREAMATIC_VIDEO_BASE_URL:'https://provider.example/v1',DREAMATIC_VIDEO_PROVIDER:'newapi-video'},signal:new AbortController().signal,onUpdate:task=>updates.push(task)};
 const task=await generateVideo(options);assert.equal(task.status,'succeeded');assert.equal(task.remoteStatus,'SUCCESS');assert.equal(posts,1);assert.equal(gets,3);assert.ok(updates.some(t=>t.status==='running'&&t.progress===50));await generateVideo(options);assert.equal(posts,1);
});
test('deterministic submit errors preserve safe diagnostics and are not posted again',async t=>{
 const f=await fixture(t),original=globalThis.fetch;t.after(()=>{globalThis.fetch=original;});let calls=0;
 globalThis.fetch=async()=>{calls++;return Response.json({error:{message:'Invalid URL (POST /v1/contents/generations/tasks)'}},{status:404});};
 const options={root:f.root,id:'bad-route',request:{content:[]},env,signal:new AbortController().signal};
 await assert.rejects(generateVideo(options),/404.*Invalid URL/);await assert.rejects(generateVideo(options),/404.*Invalid URL/);assert.equal(calls,1);
});
test('asset inventory pairs videos with covers and never exposes covers as separate generated works',async t=>{
 const f=await fixture(t),{assetInventory}=await import('../dist/run-store.js');const posterPath='artifacts/actual-cover.jpg';await videoPoster(f.path,join(f.root,posterPath));
 await writeFile(join(f.root,'artifacts/unrelated-poster.jpg'),'independent image');
 await writeFile(join(f.root,'artifacts/generated.json'),JSON.stringify({motion:{kind:'video',path:'artifacts/input.mp4',posterPath,title:'Motion work'}}));
 for(const entries of [await assetInventory(f.workspace,'demo'),await assetInventory(f.workspace)]){
  const video=entries.find(a=>a.path.endsWith('input.mp4'));assert.equal(video.posterPath,'runs/demo/'+posterPath);assert.equal(video.label,'Motion work');assert.ok(!entries.some(a=>a.path.endsWith('actual-cover.jpg')));assert.ok(entries.some(a=>a.path.endsWith('unrelated-poster.jpg')));
 }
});

test('planned generation accepts adapted video specifications and reuses the saved output',async t=>{
 const f=await fixture(t),original=globalThis.fetch,previous={};
 for(const [key,value] of Object.entries(env)){previous[key]=process.env[key];process.env[key]=value;}
 t.after(()=>{globalThis.fetch=original;for(const [key,value] of Object.entries(previous)){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
 let posts=0;
 globalThis.fetch=async(url,options={})=>{
  if(String(url)==='https://8.8.8.8/adapted.mp4')return new Response(f.bytes);
  if(options.method==='POST'){posts++;return Response.json({id:'adapted'});}
  return Response.json({status:'succeeded',content:{video_url:'https://8.8.8.8/adapted.mp4'}});
 };
 const plan=plannedVideos(video())[0],signal=new AbortController().signal;
 const result=await generatePlannedVideo(f.root,plan,{},signal);
 assert.equal(result.kind,'video');assert.equal(result.metadata.width,320);assert.equal(result.metadata.height,240);
 assert.ok(Math.abs(result.metadata.duration-2)<.2);assert.equal(result.metadata.audio,true);
 assert.ok(result.posterPath);assert.deepEqual(await readFile(join(f.root,result.path)),f.bytes);
 assert.deepEqual(await generatePlannedVideo(f.root,plan,{},signal),result);assert.equal(posts,1);
});

test('video progress sanitizes provider percentages and retains the last valid snapshot',async()=>{
 const {videoProgress}=await import('@dreamatic/project-data/workflow-progress');
 const snapshot=videoProgress(undefined,{videoTotal:2,videoItems:{one:{state:'running',progress:42},two:{state:'queued',progress:NaN},bad:{state:'invented'}}});
 assert.equal(snapshot.items.one.progress,42);assert.equal(snapshot.items.two.progress,undefined);assert.equal(snapshot.items.bad,undefined);
 assert.deepEqual(videoProgress(snapshot,{output:'unrelated text'}),snapshot);
 assert.equal(videoProgress(undefined,{videoTotal:1,videoItems:{one:{state:'running',progress:101}}}).items.one.progress,undefined);
});

test('unconfigured video service uses image-only policy and stable static fallback plans',async()=>{
 const {videoContext}=await import('../dist/video-config.js');
 const {videoAvailable,imageOnlyDesign}=await import('../dist/video-fallback.js');
 for(const config of [{...env,DREAMATIC_VIDEO_MODEL:''},{...env,DREAMATIC_VIDEO_API_KEY:''},{...env,DREAMATIC_VIDEO_ENABLED:'false'}]){
  assert.equal(videoAvailable(config),false);
  const context=JSON.parse(videoContext(config));assert.equal(context.enabled,false);assert.match(context.policy,/Continue with image-only/);
 }
 assert.equal(videoAvailable(env),true);
 const adapted=imageOnlyDesign(image+'\n'+video(),'1024x1024');
 assert.equal(plannedVideos(adapted).length,0);assert.deepEqual(plannedWorks(adapted).map(work=>work.id),['still','motion']);
 assert.match(adapted,/single decisive moment/);assert.equal(imageOnlyDesign(adapted,'1024x1024'),adapted);
 assert.equal(imageOnlyDesign(video(),'1024x1024',new Set(['motion'])),video());
});

test('missing video model completes image delivery even when Designer emits a video plan',async t=>{
 const {createServer}=await import('node:http');const {runDesign}=await import('../dist/design-pipeline.js');
 const workspace=await mkdtemp(join(tmpdir(),'dreamatic-image-fallback-')),old={...process.env};
 t.after(async()=>{process.env=old;await rm(workspace,{recursive:true,force:true});});
 let imageCalls=0,videoCalls=0,designerCalls=0;
 const server=createServer(async(req,res)=>{
  let body='';for await(const chunk of req)body+=chunk;
  if(req.url.includes('/images/generations')){imageCalls++;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({data:[{b64_json:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='}]}));return;}
  if(req.url.includes('/contents/generations/tasks')){videoCalls++;res.writeHead(500);res.end();return;}
  const data=JSON.parse(body),tools=data.tools?.map(tool=>tool.function.name)??[];
  assert.ok(JSON.stringify(data.messages).includes('Continue with image-only design'));
  const call=(id,name,args)=>({tool_calls:[{index:0,id,type:'function',function:{name,arguments:JSON.stringify(args)}}]});
  let delta;
  if(tools.includes('plan_showcase')){
   assert.ok(!tools.includes('video_generate'));
   const ids=data.messages.filter(message=>message.role==='tool').map(message=>message.tool_call_id);
   delta=!ids.includes('image')?call('image','image_generate',{ids:['motion']}):!ids.includes('showcase')?call('showcase','plan_showcase',{heroId:'motion',works:[{id:'motion',role:'hero',section:'Concept',purpose:'Show the static concept'}],direction:'A static key visual.'}):{content:'<!doctype html><html><head><meta name="viewport" content="width=device-width"></head><body><h1>Concept</h1><img src="dreamatic-image:motion" alt="Concept"></body></html>'};
  }else if(tools.includes('ask_user'))delta={content:'# Intent\nCreate static key visuals for the requested video concept.'};
  else if(tools.includes('search'))delta={content:'# Research\nOriginal visual study.'};
  else{designerCalls++;delta={content:video().replace(' [1]','')};}
  res.setHeader('Content-Type','text/event-stream');const chunk={id:'fixture',object:'chat.completion.chunk',created:1,model:'fixture',choices:[{index:0,delta:{role:'assistant',...delta},finish_reason:null}]};
  res.write(`data: ${JSON.stringify(chunk)}\n\n`);res.write(`data: ${JSON.stringify({...chunk,choices:[{index:0,delta:{},finish_reason:delta.tool_calls?'tool_calls':'stop'}]})}\n\n`);res.end('data: [DONE]\n\n');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>{server.closeAllConnections();return new Promise(resolve=>server.close(resolve));});
 const base=`http://127.0.0.1:${server.address().port}/v1`;
 Object.assign(process.env,{DREAMATIC_BASE_URL:base,DREAMATIC_API_KEY:'fixture',DREAMATIC_MODEL:'fixture',DREAMATIC_CONTEXT_WINDOW:'32768',DREAMATIC_MAX_TOKENS:'8192',DREAMATIC_PROVIDER_TYPE:'openai-compatible',DREAMATIC_IMAGE_BASE_URL:base,DREAMATIC_IMAGE_GENERATION_ENDPOINT:base+'/images/generations',DREAMATIC_IMAGE_API_KEY:'image',DREAMATIC_IMAGE_MODEL:'fixture-image',DREAMATIC_IMAGE_DEFAULT_SIZE:'1024x1024',DREAMATIC_IMAGE_CAPABILITIES:'{"sizes":["1024x1024"]}',DREAMATIC_CONFIG_DIR:workspace,DREAMATIC_VIDEO_ENABLED:'true',DREAMATIC_VIDEO_MODEL:'',DREAMATIC_VIDEO_API_KEY:'video-only',DREAMATIC_VIDEO_CAPABILITIES:''});
 const options={repoRoot:process.cwd(),workspaceDir:workspace,runId:'demo',text:'Design a video about changing light',signal:new AbortController().signal,emit(){}};
 await runDesign(options);
 const versions=await listSolutionVersions(workspace,'demo');assert.equal(versions.length,1);assert.equal(versions[0].images.length,1);assert.equal(versions[0].videos.length,0);assert.equal(videoCalls,0);assert.equal(imageCalls,1);
 // Resume an older, video-only saved draft while the service remains unconfigured.
 const root=join(workspace,'runs/demo');await writeFile(join(root,'design.md'),video().replace(' [1]',''));
 await runDesign({...options,text:'继续完成',resume:true});
 assert.equal(videoCalls,0);assert.equal(designerCalls,1,'saved video plans adapt without another design call');
 assert.equal(plannedVideos(await readFile(join(root,'design.md'),'utf8')).length,0);
});

test('new video audio defaults require scoped support and respect the off switch', async () => {
 const supported={...env,DREAMATIC_VIDEO_CAPABILITIES:JSON.stringify({baseUrl:env.DREAMATIC_VIDEO_BASE_URL,model:env.DREAMATIC_VIDEO_MODEL,capabilities:{audio:true}})};
 assert.equal(videoSettings(env).defaultAudio,false);
 assert.equal(videoSettings(supported).defaultAudio,true);
 assert.equal(JSON.parse(videoContext(supported)).defaults.audio,true);
 assert.equal(videoSettings({...supported,DREAMATIC_VIDEO_DEFAULT_AUDIO:'false'}).defaultAudio,false);
 assert.equal(videoSettings({...supported,DREAMATIC_VIDEO_MODEL:'other'}).defaultAudio,false);
 const audible=video().replace('"audio":false','"audio":true');
 validateVideoPlan(audible,supported);
 assert.throws(()=>validateVideoPlan(audible,env),/audio/);
 const {videoRequest}=await import('../dist/video-protocol.js');
 for(const audio of [true,false]) {
  const request={content:[{type:'text',text:'Waves with ocean sounds'}],duration:5,generate_audio:audio};
  assert.equal(videoRequest(request,'fixture','seedance').generate_audio,audio);
  assert.equal(videoRequest(request,'fixture','newapi-video').metadata.generate_audio,audio);
 }
});
