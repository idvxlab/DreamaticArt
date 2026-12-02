import { projectImageReference } from './design-videos.js';
import { videoSettings, seedance25 } from './video-config.js';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { physicalRunFile } from '@dreamatic/project-data';
import { generateVideo } from './video-tasks.js';
import type { PlannedVideo } from './design-videos.js';
import type { GeneratedShowcaseImage } from './showcase.js';
export async function generatePlannedVideo(root: string, video: PlannedVideo, generated: Record<string,GeneratedShowcaseImage>, signal: AbortSignal, onUpdate?: Parameters<typeof generateVideo>[0]['onUpdate']) {
  const config=videoSettings();
  const adaptive=video.mode !== 'text' && seedance25(config.model,config.get('FAMILY'));
  const content: unknown[]=[{type:'text',text:video.prompt}];
  for (const [index,id] of video.references.entries()) {
    const source=generated[id] ?? (projectImageReference(id) ? {path:id,kind:'image'} : undefined);
    if (!source || source.kind === 'video') throw new Error(`Generate reference image ${id} before video ${video.id}.`);
    const bytes=await readFile(await physicalRunFile(root,source.path));
    if (bytes.length > 30*1024*1024) throw new Error('Video reference image exceeds 30 MB.');
    content.push({type:'image_url',image_url:{url:`data:image/${extname(source.path).slice(1).replace('jpg','jpeg')};base64,${bytes.toString('base64')}`},role:index ? 'last_frame' : 'first_frame'});
  }
  const task=await generateVideo({root,id:video.id,request:{content,duration:video.duration,ratio:adaptive ? 'adaptive' : video.ratio,resolution:video.resolution,generate_audio:video.audio},signal,...(onUpdate ? {onUpdate} : {})});
  // Provider output may adapt the requested specifications. Keep its measured
  // metadata and let a successfully decoded video continue through delivery.
  return { kind:'video' as const, path:task.path!,digest:task.digest!,posterPath:task.posterPath!,posterDigest:task.posterDigest!,...(task.metadata ? {metadata:task.metadata} : {}),signature:task.signature,method:'video_generate',title:video.title };
}
