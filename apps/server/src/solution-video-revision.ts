import { imageOnlyDesign, videoAvailable } from './video-fallback.js';
import { Type } from 'typebox';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { createDreamaticAgent } from './agent-session.js';
import { promptSolutionModel } from './solution-model.js';
import { plannedWorks, plannedVideos, validateVideoPlan } from './design-videos.js';
import { plannedImages } from './design-images.js';
import { videoContext, videoSettings } from './video-config.js';
import { generatePlannedVideo } from './video-generation.js';
import { executeVideoEdit, planVideoEdit } from './video-edit.js';
import { inspectVideo, videoPoster } from './video-media.js';
import { readSolutionFile, type SolutionVersion, type SolutionDelivery } from './solution-versions.js';
import { composeSolutionShowcase } from './solution-showcase.js';
import { produceImage, type buildSolutionRevision } from './solution-revision.js';
import { bindFusionCitations, fusionCitationDirectory } from './design-citations.js';
import { atomic } from './design-pipeline.js';
import type { GeneratedShowcaseImage } from './showcase.js';
import type { VideoEditOptions } from './video-media.js';
const hash=(v: string | Buffer)=>createHash('sha256').update(v).digest('hex');
type Action={id:string;kind:'image'|'video';action:'reuse'|'edit'|'generate';sourceRef?:string;instruction?:string};
type Plan={design:string;assets:Action[]};
/** Mixed-media revisions use the existing staging, Pi submission and atomic batch publication. */
export async function buildMediaSolutionRevision(options: Parameters<typeof buildSolutionRevision>[0]): Promise<SolutionDelivery[]> {
  const {workspace,parents,staging,signal,request,operation,repoRoot}=options;
  const read=async(version:SolutionVersion,path:string)=>(await readSolutionFile(workspace,version.runId,version.id,path)).bytes;
  const sources=await Promise.all(parents.map(async(version,index)=>({version,design:(await read(version,version.designPath)).toString(),exhibition:version.exhibitionPath?(await read(version,version.exhibitionPath)).toString():'',note:options.sourceNotes[index]})));
  const inventory=new Map<string,{version:SolutionVersion;id:string;kind:'image'|'video';path:string;posterPath?:string}>();
  for(const [index,version] of parents.entries()) {
    for(const image of version.images) inventory.set(`v${index+1}:${image.id}`,{version,...image,kind:'image'});
    for(const video of version.videos??[]) inventory.set(`v${index+1}:${video.id}`,{version,...video,kind:'video'});
  }
  const citations=operation==='fuse'?fusionCitationDirectory(sources.map(s=>s.design)):undefined;
  const key=hash(JSON.stringify([2,parents.map(p=>p.id),operation,request,options.replacement,options.outputCount,options.sourceNotes,videoContext()]));
  const root=join(staging,key);await mkdir(root,{recursive:true});
  let plans:Plan[]|undefined;
  const validate=(values:Plan[])=>{
    if(!Array.isArray(values)||values.length!==options.outputCount)throw new Error('Submit the requested number of complete solution plans.');
    for(const plan of values) {
      if (!videoAvailable()) {
        const replacements = new Set(plan.assets.filter(action => action.kind === 'video' && action.action === 'generate').map(action => action.id));
        const retained = new Set(plan.assets.filter(action => action.kind === 'video' && !replacements.has(action.id)).map(action => action.id));
        plan.design = imageOnlyDesign(plan.design, process.env.DREAMATIC_IMAGE_DEFAULT_SIZE?.trim() || '2048x2048', retained);
        for (const action of plan.assets) if (replacements.has(action.id)) action.kind = 'image';
      }
      if(typeof plan.design!=='string'||!Array.isArray(plan.assets)||!plan.assets.length)throw new Error('A complete design and media actions are required.');
      if(new Set(plan.assets.map(a=>a.id)).size!==plan.assets.length)throw new Error('Media IDs must be unique.');
      // Reuse inherits immutable source generation specs; captions may change independently.
      for(const action of plan.assets) if(action.kind==='image' && action.action==='reuse' && action.sourceRef){
        const source=inventory.get(action.sourceRef);
        const original=source && plannedImages(sources.find(s=>s.version.id===source.version.id)!.design).find(i=>i.id===source.id);
        if(original) plan.design=plan.design.replace(new RegExp(`(^## Image: ${action.id}[^\\S\\r\\n]*\\r?\\n)([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`,'m'),(_block,heading:string,body:string)=>heading+body.replace(/^### (Prompt|Size)[^\S\r\n]*\r?\n[\s\S]*?(?=^#{1,3} |$(?![\s\S]))/gm,(_field:string,name:string)=>`### ${name}\n${name==='Prompt'?original.prompt:original.size}\n`));
      }
      const works=plannedWorks(plan.design);
      const newVideos=plannedVideos(plan.design).filter(v=>plan.assets.some(a=>a.id===v.id&&a.action==='generate'));
      const config=videoSettings();
      if(newVideos.length && (plan.assets.filter(a=>a.kind==='video').length > Number(config.get('MAX_COUNT')) || newVideos.reduce((sum,v)=>sum+v.duration,0)>Number(config.get('MAX_TOTAL_SECONDS')))) throw new Error('Revision exceeds video count or duration budget.');
      for(const action of plan.assets){
        if(!/^[a-zA-Z0-9_-]+$/.test(action.id)||!['reuse','edit','generate'].includes(action.action)||!['image','video'].includes(action.kind))throw new Error('Invalid media action.');
        const source=action.sourceRef?inventory.get(action.sourceRef):undefined;
        if(action.action!=='generate'&&(!source||source.kind!==action.kind))throw new Error('Reuse/edit requires an exact sourceRef of the same media type.');
        if(action.action==='generate'&&action.sourceRef)throw new Error('Generate must omit sourceRef. Use edit for existing materials.');
        if(action.action==='edit'&&!action.instruction?.trim())throw new Error('Editing requires an explicit instruction.');
        if(action.kind==='image'&&!plannedImages(plan.design).some(w=>w.id===action.id))throw new Error('Every image action needs a complete Image section.');
        if(action.kind==='video'&&action.action==='generate'&&!plannedVideos(plan.design).some(w=>w.id===action.id))throw new Error('New videos require complete Video sections.');
      }
      for(const work of works)if(!plan.assets.some(a=>a.id===work.id&&a.kind===('kind'in work?'video':'image')))throw new Error(`No action for planned work ${work.id}`);
      // Additions and local replacements cannot accidentally discard unaffected source works.
      if(['append','replace','recompose'].includes(operation))for(const [ref,source]of inventory){
        const action=plan.assets.find(a=>a.sourceRef===ref);
        if(!action||action.id!==source.id||((operation==='recompose'||operation==='append'||source.id!==options.replacement)&&action.action!=='reuse'))throw new Error('Preserve every unaffected source material and its ID.');
      }
      if(operation==='replace'&&plan.assets.length!==inventory.size)throw new Error('Local replacement cannot add or remove works.');
    }
  };
  try {const saved=JSON.parse(await readFile(join(root,'plan.json'),'utf8'));if(saved.key===key&&saved.digest===hash(JSON.stringify(saved.plans))){validate(saved.plans);plans=saved.plans;}}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')options.report?.({actor:'system',label:'Rebuild media plan',state:'started'});}
  if(!plans&&operation==='recompose')plans=[{design:sources[0]!.design,assets:[...inventory].map(([sourceRef,item])=>({id:item.id,kind:item.kind,action:'reuse',sourceRef}))}];
  if(!plans){
    let accepted:Plan[]|undefined;let issue='';let rejected=0;
    const agent=await createDreamaticAgent({root,repoRoot,role:'editor',textOnly:true,observeHttpStream:true,skillRequest:request,
      systemPrompt:`You edit mixed image/video design solutions. Submit complete outputs using submit_media_revision. Preserve identity, user constraints and unaffected materials. For each output provide full design Markdown plus an asset action for EVERY retained/new work. Image sections use ## Image: id, ### Introduction, ### Size (WIDTHxHEIGHT), ### Prompt. New video sections use ## Video: id, ### Title, ### Introduction, ### Parameters (JSON: duration,ratio,resolution,mode=text|image|first-last,references=image IDs,audio=boolean), ### Prompt (standalone motion, camera, timing, ending and preservation). Reuse existing video without a generation spec using ## Showcase videos followed by - id: title. Do not leave removed video sections in the design. IDs unique across media. SourceRef must exactly match inventory. Reuse means no generation; preserve the original image prompt/size. Edit means same-type modification of an exact sourceRef; put the user's edit instruction in instruction. Generate means genuinely new material; omit sourceRef. Do not use generate to bypass a requested edit. Uploaded video need not have a generation prompt. Unmentioned videos are retained; only remove requested works. Append preserves source design and all works, adding genuinely new content. Replace changes only the selected target. Recompose never generates. Fuse resolves ID collisions and maps supplied canonical citation numbers; split explicitly assigns videos to complete outputs rather than blindly copying every video. Reference-video regeneration is distinct from native editing; ask clarification when intent is ambiguous. Editing supports trim/mute/cover and model-based regeneration/modification; no timeline, subtitles or music mixing. Pure video allowed. Return clarification through ask_media_clarification when needed. Video settings: ${videoContext()}`,
      tools:[{name:'ask_media_clarification',label:'Clarify media revision',description:'Record the precise unresolved question.',parameters:Type.Object({question:Type.String()}),async execute(_id,params){throw new Error(`Please clarify: ${(params as {question:string}).question}`);}},
      {name:'submit_media_revision',label:'Submit media revision',description:'Submit every output and all retained/new media actions.',parameters:Type.Object({outputs:Type.Array(Type.Object({design:Type.String(),assets:Type.Array(Type.Object({id:Type.String(),kind:Type.Union([Type.Literal('image'),Type.Literal('video')]),action:Type.Union([Type.Literal('reuse'),Type.Literal('edit'),Type.Literal('generate')]),sourceRef:Type.Optional(Type.String()),instruction:Type.Optional(Type.String())}))}))}),async execute(_id,params){try{const values=(params as {outputs:Plan[]}).outputs;validate(values);accepted=values;}catch(error){rejected++;issue=(error as Error).message;throw error;}return {content:[{type:'text',text:'Media plan accepted.'}],details:{}};}}]
    });
    await promptSolutionModel(agent,JSON.stringify({operation,request,replacement:options.replacement,outputCount:options.outputCount,sources:sources.map(s=>({title:s.version.title,design:s.design,exhibition:s.exhibition,note:s.note})),inventory:[...inventory].map(([sourceRef,a])=>({sourceRef,id:a.id,kind:a.kind})),canonicalReferences:citations?.directory}),signal,'editor',options.report,{shouldStop:()=>rejected>=3,retryIf:()=>!accepted,retryMessage:()=>`Submit a corrected complete media plan. ${issue}`});
    if(!accepted)throw new Error(issue||'No media revision plan submitted.');plans=accepted;
    if(citations)plans=plans.map(p=>({...p,design:bindFusionCitations(p.design,citations.directory)}));
  }
  await atomic(join(root,'plan.json'),{key,digest:hash(JSON.stringify(plans)),plans});
  const deliveries:SolutionDelivery[]=[];
  for(const [index,plan]of plans.entries()){
    signal.throwIfAborted();const output=join(root,`output-${index+1}`);await mkdir(join(output,'artifacts'),{recursive:true});
    const generated:Record<string,GeneratedShowcaseImage>={},videoTitles:Record<string,string>={};
    // All images precede videos, satisfying every image-to-video dependency.
    for(const action of [...plan.assets.filter(a=>a.kind==='image'),...plan.assets.filter(a=>a.kind==='video')]){
      signal.throwIfAborted();await options.progress(action.kind==='video'?'videos':'images',index);
      const source=action.sourceRef?inventory.get(action.sourceRef):undefined;
      const bytes=source?await read(source.version,source.path):undefined;
      const signature=hash(JSON.stringify([action,source&&source.version.files[source.path],plan.design,videoContext(),action.kind === 'image' && action.action !== 'reuse' ? Object.fromEntries(Object.entries(process.env).filter(([key])=>key.startsWith('DREAMATIC_IMAGE_') && !key.includes('KEY'))) : null]));
      const receiptPath=join(output,`.asset-${action.id}.json`);
      let result:GeneratedShowcaseImage|undefined;
      try {const receipt=JSON.parse(await readFile(receiptPath,'utf8'));if(receipt.signature===signature&&hash(await readFile(join(output,receipt.result.path)))===receipt.result.digest&&(!receipt.result.posterPath||hash(await readFile(join(output,receipt.result.posterPath)))===receipt.result.posterDigest))result=receipt.result;}catch{/* Regenerate only missing/damaged asset. */}
      if(!result){
        if(action.action==='reuse'){
          const path=parents.length===1?source!.path:`artifacts/${action.id}-${hash(bytes!).slice(0,12)}${extname(source!.path)}`;
          await writeFile(join(output,path),bytes!);result={kind:action.kind,path,digest:hash(bytes!)};
          if(action.kind==='video'){
            const posterPath=`artifacts/${action.id}-${hash(bytes!).slice(0,12)}-poster.jpg`;
            if(source!.posterPath)await writeFile(join(output,posterPath),await read(source!.version,source!.posterPath));else await videoPoster(join(output,path),join(output,posterPath),0,signal);
            result.posterPath=posterPath;result.posterDigest=hash(await readFile(join(output,posterPath)));
          }
        }else if(action.kind==='image'){
          const image=plannedImages(plan.design).find(w=>w.id===action.id)!;
          const imageResult=await produceImage({...image,...(action.instruction?{prompt:action.instruction}:{})},action.action==='edit'?bytes:undefined,signal,options.report);
          const digest=hash(imageResult.bytes),path=`artifacts/${action.id}-${digest.slice(0,12)}.${imageResult.extension}`;
          await writeFile(join(output,path),imageResult.bytes);result={path,digest};
        }else if(action.action==='generate'){
          // Validate only new generation units; retained uploaded videos are evidence, not executable plans.
          const video=plannedVideos(plan.design).find(w=>w.id===action.id)!;
          const imageSections=plan.design.replace(/^## Video: [\s\S]*?(?=^## |$(?![\s\S]))/gm,block=>block.startsWith(`## Video: ${video.id}\n`)?block:'');
          validateVideoPlan(imageSections);
          result=await generatePlannedVideo(output,video,generated,signal,task=>options.report?.({actor:'system',label:'Video generation',state:task.status==='succeeded'?'completed':'started',detail:task.status}));
        }else{
          const instruction=action.instruction!;
          const edit=await planVideoEdit(output,instruction,[{id:source!.id,title:source!.id,kind:extname(source!.path).slice(1)}],signal,options.report);
          const edited=await executeVideoEdit({root:output,id:`revision-${action.id}`,bytes:bytes!,kind:extname(source!.path).slice(1),prompt:instruction,edit,signal,...(options.report?{report:options.report}:{})});
          const digest=hash(edited.bytes),path=`artifacts/${action.id}-${digest.slice(0,12)}.mp4`,posterPath=`artifacts/${action.id}-${digest.slice(0,12)}-poster.jpg`;
          await writeFile(join(output,path),edited.bytes);await writeFile(join(output,posterPath),edited.poster);
          result={kind:'video',path,digest,posterPath,posterDigest:hash(edited.poster),metadata:edited.metadata};
        }
        await atomic(receiptPath,{signature,result});
      }
      generated[action.id]=result;
      if(action.kind==='video')videoTitles[action.id]=plannedVideos(plan.design).find(v=>v.id===action.id)?.title??source?.id??action.id;
    }
    await options.progress('showcase',index);
    const delivery=await composeSolutionShowcase({repoRoot,staging:output,request,signal,designText:plan.design,generated,videoTitles,previousExhibition:sources.map(s=>s.exhibition).join('\n\n'),...(parents.length===1?{previousHtml:await read(parents[0]!,parents[0]!.showcasePath)}:{}),...(options.report?{report:options.report}:{})});
    deliveries.push(delivery);
  }
  return deliveries;
}
