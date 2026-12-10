import { markGenerationUncertain } from './cloud-policy.js';
import { videoEndpoint, videoRequest, normalizeVideoTask, type VideoProtocol } from './video-protocol.js';
import { Agent } from 'undici';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile, realpath, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { videoSettings } from './video-config.js';
import { inspectVideo, videoPoster, mediaCommand } from './video-media.js';
export const videoHash = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');
export interface VideoTask {
  protocol?: VideoProtocol; remoteStatus?: string; progress?: number; httpStatus?: number;
  id: string; signature: string; base: string; model: string; request: unknown; remoteId?: string;
  status: 'submitting'|'unknown'|'queued'|'running'|'downloading'|'succeeded'|'failed'|'cancelled'|'interrupted';
  attempt: number; createdAt: string; updatedAt: string; error?: string; remoteCancel?: 'confirmed'|'unsupported'|'failed';
  path?: string; digest?: string; posterPath?: string; posterDigest?: string; metadata?: Awaited<ReturnType<typeof inspectVideo>>;
}
const active = new Map<string, Promise<VideoTask>>();
let slots = 0;
async function json(path: string, value: unknown) {
  const tmp = `${path}.${randomUUID()}.tmp`; await writeFile(tmp,JSON.stringify(value,null,2),{mode:0o600}); await rename(tmp,path);
}
async function safeDownload(raw: string, signal: AbortSignal, limit: number): Promise<Buffer> {
  let url = new URL(raw);
  for (let redirects = 0; redirects < 5; redirects++) {
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Video download requires a public HTTPS URL.');
    const host = url.hostname.replace(/^\[|\]$/g,'');
    const addresses = isIP(host) ? [{address:host}] : await lookup(host,{all:true,family:4});
    if (!addresses.length || addresses.some(({address}) => /^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.|::|fc|fd|fe80)/i.test(address) || address.includes(':'))) throw new Error('Private video download addresses are blocked.');
    const address=addresses[0]!.address;
    const dispatcher=new Agent({connect:{lookup: (_hostname, options, callback) => {
      if (options.all) callback(null,[{address,family:4}]); else callback(null,address,4);
    }}});
    try {
    const response = await fetch(url,{signal,redirect:'manual',...{dispatcher}});
    if ([301,302,303,307,308].includes(response.status)) { await response.body?.cancel(); url = new URL(response.headers.get('location') || '',url); continue; }
    if (!response.ok || !response.body) { await response.body?.cancel(); throw new Error('Video download failed. Retry to download the existing remote task.'); }
    if (Number(response.headers.get('content-length')) > limit) { await response.body.cancel(); throw new Error('Video exceeds configured byte budget.'); }
    const chunks: Buffer[]=[]; let size=0;
    for await (const chunk of response.body) { size += chunk.length; if (size > limit) { throw new Error('Video exceeds configured byte budget.'); } chunks.push(Buffer.from(chunk)); }
    return Buffer.concat(chunks);
    } finally { await dispatcher.close(); }
  }
  throw new Error('Too many video download redirects.');
}
export async function generateVideo(options: { root: string; id: string; request: Record<string,unknown>; signal: AbortSignal; env?: NodeJS.ProcessEnv; onUpdate?: (task: VideoTask) => void | Promise<void> }): Promise<VideoTask> {
  if (!/^[a-zA-Z0-9_-]+$/.test(options.id)) throw new Error('Invalid video id');
  const c = videoSettings({...options.env ?? process.env});
  if (!c.enabled || !c.key || !c.model) throw new Error('Configure and enable the video model in Settings.');
  const protocol = c.get('PROVIDER') as VideoProtocol;
  if (!['seedance','newapi-video'].includes(protocol)) throw new Error('Unsupported video protocol.');
  const wireRequest=videoRequest(options.request,c.model,protocol);
  const signature = videoHash(JSON.stringify([c.base,c.model,options.request,...(protocol === 'seedance' ? [] : [protocol])]));
  options.signal.throwIfAborted();
  if (Buffer.byteLength(JSON.stringify(options.request)) > 64*1024*1024) throw new Error('Video request exceeds the 64 MB protocol budget.');
  const actualRoot=await realpath(options.root);
  const folder = join(actualRoot,'video-tasks'); await mkdir(folder,{recursive:true});
  if (await realpath(folder) !== folder) throw new Error('Invalid video task directory.');
  const path = join(folder,`${options.id}-${signature.slice(0,16)}.json`);
  if (await lstat(path).then(s=>s.isSymbolicLink()).catch(error=>{if(error.code==='ENOENT')return false;throw error;})) throw new Error('Invalid video task record.');
  const running = active.get(path); if (running) return running;
  const operation = (async () => {
    const signal = AbortSignal.any([options.signal,AbortSignal.timeout(Number(c.get('TIMEOUT_MS')))]);
    let task: VideoTask;
    try { task = JSON.parse(await readFile(path,'utf8')); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; task = { id: options.id, signature, protocol, base:c.base, model:c.model, request: JSON.parse(JSON.stringify(options.request, (_key,value) => typeof value === 'string' && value.startsWith('data:') ? `sha256:${videoHash(value)}` : value)), status:'submitting',attempt:0,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString() }; }
    const save = async () => { task.updatedAt=new Date().toISOString(); await json(path,task); await options.onUpdate?.(structuredClone(task)); };
    if (task.status === 'succeeded' && task.path && task.posterPath && await readFile(join(options.root,task.path)).then(b => videoHash(b) === task.digest).catch(()=>false) && await readFile(join(options.root,task.posterPath)).then(b => videoHash(b) === task.posterDigest).catch(()=>false)) return task;
    if (!task.remoteId && ['unknown','submitting'].includes(task.status) && task.attempt > 0) {markGenerationUncertain(); throw new Error('Video submission result is unknown. Inspect the provider task list; automatic resubmission is blocked to avoid duplicate charges.');}
    if (!task.remoteId && task.status === 'failed' && task.httpStatus && task.httpStatus < 500 && task.httpStatus !== 429) throw new Error(task.error ?? `Video provider HTTP ${task.httpStatus}. Correct the configuration before submitting again.`);
    while (slots >= Number(c.get('CONCURRENCY'))) await delay(100,undefined,{signal});
    slots++;
    const artifacts=join(actualRoot,'artifacts'); await mkdir(artifacts,{recursive:true}); if(await realpath(artifacts)!==artifacts) {slots--;throw new Error('Invalid video artifacts directory.');}
    const endpoint = videoEndpoint(task.base, task.protocol ?? 'seedance');
    const api = async (method: string, suffix = '', body?: unknown) => {
      const response = await fetch(endpoint+suffix,{method,headers:{Authorization:`Bearer ${c.key}`,'Content-Type':'application/json'},...(body ? {body:JSON.stringify(body)} : {}),signal:AbortSignal.any([signal,AbortSignal.timeout(60000)])});
      if(response.status === 204) return {};
      if(!response.body) throw new Error('Empty video provider response.');
      let size=0;const chunks:Buffer[]=[];for await(const chunk of response.body){size+=chunk.length;if(size>1024*1024)throw new Error('Video provider JSON response exceeds 1 MB.');chunks.push(Buffer.from(chunk));}
      let data: Record<string,any> = {}; try { data=JSON.parse(Buffer.concat(chunks).toString()); } catch { if(response.ok) throw new Error('Invalid video provider JSON response.'); }
      if (!response.ok) {
        const detail = typeof data.error?.message === 'string' ? data.error.message : typeof data.message === 'string' ? data.message : '';
        const hint = response.status === 404 ? ' Check the video protocol and Base URL; New API uses /v1/video/generations, native Seedance uses /contents/generations/tasks.' : '';
        const error = new Error(`Video provider HTTP ${response.status}${detail ? ': '+detail.slice(0,1200) : ''}.${hint}`);
        Object.assign(error,{httpStatus:response.status}); throw error;
      }
      return data;
    };
    try {
      if (!task.remoteId) {
        await mediaCommand('ffmpeg',['-version'],signal); await mediaCommand('ffprobe',['-version'],signal);
        if (task.attempt >= Number(c.get('RETRY_ATTEMPTS'))) throw new Error('Video submission attempt budget exhausted.');
        task.status='submitting'; task.attempt++; await save();
        try {
          const result = await api('POST','',wireRequest);
          const id=normalizeVideoTask(result).id;
          if (!id || !/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('Invalid video provider task id');
          task.remoteId=id; task.status='queued'; await save();
        } catch(error) { const httpStatus=(error as {httpStatus?:number}).httpStatus; if(httpStatus) task.httpStatus=httpStatus; task.status = (error as {httpStatus?:number}).httpStatus && (error as {httpStatus:number}).httpStatus < 500 ? 'failed' : 'unknown'; await save(); throw error; }
      }
      let failures=0, unknownStates=0;
      while (true) {
        signal.throwIfAborted();
        let remote: Record<string,any>;
        try { remote=await api('GET',`/${encodeURIComponent(task.remoteId!)}`); failures=0; }
        catch(error) { if (++failures >= Number(c.get('RETRY_ATTEMPTS'))) throw error; await delay(Number(c.get('POLL_MS'))*failures,undefined,{signal}); continue; }
        const normalized=normalizeVideoTask(remote);
        task.remoteStatus=normalized.rawStatus; if(normalized.progress !== undefined)task.progress=normalized.progress; else delete task.progress;
        if (normalized.state === 'failed' || normalized.state === 'cancelled') { task.status=normalized.state; await save(); throw new Error(`Remote video task ${normalized.rawStatus}${normalized.error ? ': '+normalized.error : ''}.`); }
        if (normalized.state === 'succeeded') {
          task.status='downloading'; await save();
          const bytes=await safeDownload(normalized.url ?? '',signal,Number(c.get('MAX_BYTES')));
          const relative=`artifacts/${options.id}-${signature.slice(0,12)}.mp4`, posterPath=`artifacts/${options.id}-${signature.slice(0,12)}-poster.jpg`;
          await mkdir(join(options.root,'artifacts'),{recursive:true});
          const pending=join(options.root,`${relative}.pending.mp4`);
          for (const outputPath of [pending,join(options.root,relative),join(options.root,posterPath)]) if(await lstat(outputPath).then(s=>s.isSymbolicLink()).catch(error=>{if(error.code==='ENOENT')return false;throw error;})) throw new Error('Invalid video output path.');
          await writeFile(pending,bytes);
          const metadata=await inspectVideo(pending,signal);
          await videoPoster(pending,join(options.root,posterPath),0,signal);
          await rename(pending,join(options.root,relative));
          await json(join(options.root,`${relative}.json`),{tool:'video_generate',generationModel:{model:task.model,provider:task.base,source:'request'},taskId:task.id,remoteId:task.remoteId,requested:task.request,metadata});
          task={...task,status:'succeeded',path:relative,digest:videoHash(bytes),posterPath,posterDigest:videoHash(await readFile(join(options.root,posterPath))),metadata}; delete task.error; await save(); return task;
        }
        if (!normalized.state) {
          await save();
          if(++unknownStates >= Number(c.get('RETRY_ATTEMPTS'))) throw new Error(`Unrecognized remote video status: ${normalized.rawStatus || '(missing)'}. The remote task is retained; resume to query it without resubmitting.`);
          await delay(Number(c.get('POLL_MS')),undefined,{signal}); continue;
        }
        unknownStates=0; task.status=normalized.state; await save(); await delay(Number(c.get('POLL_MS')),undefined,{signal});
      }
    } catch(error) {
      task.error = error instanceof Error ? error.message.replaceAll(c.key, '[redacted]').replace(/https?:\/\/\S+/g, '[remote URL]') : 'Video task failed';
      if (options.signal.aborted && task.remoteId) {
        // Ark deletion only cancels queued tasks; do not delete a running/completed record.
        if (task.status === 'queued' && (task.protocol ?? 'seedance') === 'seedance') {
          try { const response = await fetch(`${endpoint}/${encodeURIComponent(task.remoteId)}`,{method:'DELETE',headers:{Authorization:`Bearer ${c.key}`},signal:AbortSignal.timeout(10000)}); task.remoteCancel=response.ok ? 'confirmed' : 'failed'; if(response.ok) task.status='cancelled'; await response.body?.cancel(); }
          catch { task.remoteCancel='failed'; }
        } else task.remoteCancel='unsupported';
      }
      if (!['unknown','failed','cancelled'].includes(task.status)) task.status='interrupted';
      if(['unknown','interrupted'].includes(task.status) && task.attempt>0)markGenerationUncertain();
      await save(); throw new Error(task.error);
    } finally { slots--; }
  })();
  active.set(path,operation);
  try { return await operation; } finally { active.delete(path); }
}
