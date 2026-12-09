import { Type } from 'typebox';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { createDreamaticAgent } from './agent-session.js';
import { promptSolutionModel } from './solution-model.js';
import { projectFileContent, projectMediaCatalog, type ProjectFile } from './project-files.js';
import { storeProjectMedia, projectInputDirectory } from './media-upload.js';
import { inspectVideo, localVideoEdit, validateVideoEdit, type VideoEditOptions } from './video-media.js';
import { videoContext, videoSettings, seedance25 } from './video-config.js';
import { generateVideo, videoHash } from './video-tasks.js';
import type { EditActivityReporter } from './edit-activity.js';

export async function planVideoEdit(root: string, request: string, inputs: Array<{id: string; kind: string; title: string}>, signal: AbortSignal, report?: EditActivityReporter): Promise<VideoEditOptions> {
  const simple = /^\/(trim|mute|cover|video|regenerate)(?:\s+([\s\S]*))?$/i.exec(request.trim());
  if (simple) {
    const body = simple[2] ?? '';
    if (simple[1] === 'trim') { const values = body.trim().split(/\s+/).map(Number); const options: VideoEditOptions = {operation:'trim',start:values[0]!,end:values[1]!}; validateVideoEdit(options); return options; }
    if (simple[1] === 'mute') return {operation:'mute'};
    if (simple[1] === 'cover') { const options: VideoEditOptions = {operation:'cover',coverTime:Number(body)}; validateVideoEdit(options); return options; }
  }
  let result: VideoEditOptions | undefined;
  let clarification: string | undefined;
  const agent = await createDreamaticAgent({root,role:'editor',textOnly:true,observeHttpStream:true,
    systemPrompt:`Plan a video edit using the real request and input types. Call submit_video_edit exactly once. Never execute anything. Supported operations: image-to-video (one source image as first frame), regenerate (one source video as reference, a NEW video rather than preservation), modify (native video edit, only if videoEdit is verified), trim (start/end seconds), mute, cover (coverTime seconds). Do not infer concatenation from multiple inputs; exactly one input is currently supported. Preserve source duration, ratio and audio unless user explicitly requests change; omit those fields to inherit. A video reference is not native editing: if asked to modify and videoEdit is unavailable, request clarification to regenerate instead. Ask clarification for conflicting, ambiguous, unsupported or multiple-target requests using the clarification field; do not guess. Do not reinterpret subtitle/music/timeline requests as regeneration. Configuration: ${videoContext()}`,
    tools:[{name:'submit_video_edit',label:'Plan video edit',description:'Submit the operation, or clarification if unresolved.',parameters:Type.Object({
      clarification:Type.Optional(Type.String()),operation:Type.Optional(Type.Union(['regenerate','modify','trim','mute','cover','image-to-video'].map(v=>Type.Literal(v)))),
      start:Type.Optional(Type.Number()),end:Type.Optional(Type.Number()),coverTime:Type.Optional(Type.Number()),duration:Type.Optional(Type.Number()),ratio:Type.Optional(Type.String()),resolution:Type.Optional(Type.String()),audio:Type.Optional(Type.Boolean())
    }),async execute(_id,params){ const value=params as VideoEditOptions & {clarification?:string}; if(value.clarification) clarification=value.clarification; else {validateVideoEdit(value); result=value;} return {content:[{type:'text',text:'Video plan recorded.'}],details:{}}; }}]
  });
  await promptSolutionModel(agent,JSON.stringify({request,inputs}),signal,'editor',report);
  if (clarification) throw new Error(`Please clarify: ${clarification}`);
  if (!result) throw new Error('Editor did not submit a video operation. Clarify the target and requested change.');
  return result;
}
export async function executeVideoEdit(options: {root: string; id: string; bytes: Buffer; kind: string; prompt: string; edit: VideoEditOptions; signal: AbortSignal; env?: NodeJS.ProcessEnv; report?: EditActivityReporter}) {
  const {root,id,bytes,kind,prompt,edit,signal}=options;
  validateVideoEdit(edit);
  if (['trim','mute','cover'].includes(edit.operation)) {
    if (!/^(mp4|webm|mov)$/.test(kind)) throw new Error('This operation requires one video input.');
    return {...await localVideoEdit(bytes,edit,signal), model:'local-media', executor:edit.operation};
  }
  const c=videoSettings(options.env), image=edit.operation === 'image-to-video';
  if (image ? !/^(png|jpe?g|webp)$/.test(kind) : !/^(mp4|webm|mov)$/.test(kind)) throw new Error('The source type does not match the video operation.');
  const capability=image ? 'imageToVideo' : edit.operation === 'modify' ? 'videoEdit' : 'videoReference';
  if (c.capabilities[capability] !== true) throw new Error(`Video capability is unsupported or unverified: ${capability}. Configure verified model capabilities in Settings.`);
  const folder=await mkdtemp(join(tmpdir(),'dreamatic-video-source-'));
  try {
    const input=join(folder,'input');await writeFile(input,bytes);
    const source=image ? undefined : await inspectVideo(input,signal);
    const duration=edit.duration ?? (source ? Math.round(source.duration) : Number(c.get('DEFAULT_DURATION')));
    const ratio=edit.ratio ?? (source ? 'adaptive' : c.get('DEFAULT_RATIO'));
    const resolution=edit.resolution ?? (source ? (Math.min(source.width,source.height) >= 1080 ? '1080p' : Math.min(source.width,source.height) >= 720 ? '720p' : '480p') : c.get('DEFAULT_RESOLUTION'));
    const audio=edit.audio ?? source?.audio ?? c.defaultAudio;
    if (audio && c.capabilities.audio !== true) throw new Error('Preserving sound requires verified audio support. Request muting explicitly to continue.');
    if (duration <= 0 || duration > Number(c.get('MAX_TOTAL_SECONDS'))) throw new Error('Video duration exceeds budget.');
    for (const [key,value] of [['durations',duration],['ratios',ratio],['resolutions',resolution]] as const) {
      const allowed=c.capabilities[key] as Array<string|number>|undefined;
      if(allowed && !allowed.includes(value)) throw new Error(`Requested or inherited video ${key} is unsupported. Specify an acceptable change explicitly.`);
    }
    if(bytes.length > 30*1024*1024) throw new Error('Video generation references must be under 30 MB for inline submission.');
    const mediaType=image ? 'image_url' : 'video_url';
    const mime=image ? `image/${kind.replace('jpg','jpeg')}` : kind === 'mov' ? 'video/quicktime' : `video/${kind}`;
    const guide = seedance25(c.model,c.get('FAMILY'));
    if (edit.operation === 'modify' && !guide) throw new Error('Native video editing requires the verified Seedance 2.5 protocol family.');
    if (edit.operation === 'modify' && (!source || source.duration < 4 || source.duration > 30 || edit.duration !== undefined || edit.ratio !== undefined)) throw new Error('Seedance 2.5 editing requires a 4–30 second source and preserves its duration/aspect ratio. Use trim or explicitly regenerate for other sizes.');
    const content=[{type:'text',text:prompt}, {type:mediaType,[mediaType]:{url:`data:${mime};base64,${bytes.toString('base64')}`},role:image ? 'first_frame' : 'reference_video'}];
    const task=await generateVideo({root,id,request:{content,duration:edit.operation === 'modify' ? -1 : duration,ratio:guide && (image || edit.operation === 'modify') ? 'adaptive' : ratio,resolution,generate_audio:audio,...(edit.operation === 'modify' ? {omni_reference_task_type:'edit'} : !image && guide ? {omni_reference_task_type:'reference'} : {})},signal,...(options.env ? {env:options.env} : {}),onUpdate:task=>options.report?.({actor:'system',label:'Video generation',state:task.status === 'succeeded' ? 'completed' : 'started',detail:task.status})});
    const metadata=task.metadata!;
    if (source && (edit.duration === undefined && Math.abs(metadata.duration-source.duration)>0.15 || edit.ratio === undefined && Math.abs(metadata.width/metadata.height-source.width/source.height)>0.02 || edit.audio === undefined && metadata.audio !== source.audio)) throw new Error('Generated video did not preserve requested duration, aspect ratio or audio. Output is retained in the task record; explicitly request adaptation before retrying.');
    return {bytes:await readFile(join(root,task.path!)),poster:await readFile(join(root,task.posterPath!)),metadata,model:c.model,executor:edit.operation};
  } finally {await rm(folder,{recursive:true,force:true});}
}
export async function editProjectVideo(workspace: string, runId: string, inputIds: string[], prompt: string, signal: AbortSignal, env: NodeJS.ProcessEnv, provenance: {taskId:string;attempt:number}, report?: EditActivityReporter) {
  env={...env};
  const catalog=await projectMediaCatalog(workspace,runId,inputIds), inputs=inputIds.map(id=>catalog.find(file=>file.id===id));
  if(inputs.length !== 1 || !inputs[0]) throw new Error('Video editing requires exactly one available source. Select a target; multiple videos are not automatically concatenated.');
  const file=inputs[0], root=join(workspace,'runs',runId);
  const folder=await projectInputDirectory(workspace,runId,'media-edits');
  const planPath=join(folder,`${provenance.taskId}-video-plan.json`);
  let edit:VideoEditOptions;
  try { const plan=JSON.parse(await readFile(planPath,'utf8')); if(plan.prompt !== prompt || plan.inputId !== file.id) throw new Error('Video task inputs changed'); edit=plan.edit; }
  catch(error) { if((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; edit=await planVideoEdit(root,prompt,[file],signal,report);await writeFile(planPath,JSON.stringify({prompt,inputId:file.id,edit})); }
  const source=await projectFileContent(workspace,runId,file.id);
  const result=await executeVideoEdit({root,id:`edit-${provenance.taskId}`,bytes:source.data,kind:file.kind,prompt,edit,signal,env,...(report ? {report} : {})});
  const saved=await storeProjectMedia(workspace,runId,`${file.title.replace(/\.[^.]+$/,'')}-edit.${edit.operation === 'cover' ? file.kind : 'mp4'}`,result.bytes);
  const cover=await storeProjectMedia(workspace,runId,'video-cover.jpg',result.poster);
  const recordId=randomUUID();
  const output={...saved,path:saved.id,category:'assets' as const,group:'Uploaded files',model:result.model,editSize:`${result.metadata.width}x${result.metadata.height}`,editId:recordId,outputDimensions:{width:result.metadata.width,height:result.metadata.height}};
  await writeFile(join(folder,`${recordId}.json`),JSON.stringify({...provenance,id:recordId,createdAt:new Date().toISOString(),outputId:saved.id,outputKind:saved.kind,posterId:cover.id,model:result.model,executor:result.executor,edit,inputIds,prompt,metadata:result.metadata,digest:videoHash(result.bytes)}));
  return output;
}
