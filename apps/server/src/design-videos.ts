import { readFile } from 'node:fs/promises';
import { physicalRunFile } from '@dreamatic/project-data';
import { imageDimensions } from './image-edit-size.js';
import { videoSettings } from './video-config.js';
import { plannedImages, type PlannedImage } from './design-images.js';
export interface PlannedVideo extends PlannedImage {
  kind: 'video'; title: string; duration: number; ratio: string; resolution: string;
  mode: 'text' | 'image' | 'first-last'; references: string[]; audio: boolean;
}
export function plannedVideos(markdown: string): PlannedVideo[] {
  return [...markdown.matchAll(/^## Video: ([a-zA-Z0-9_-]+)[^\S\r\n]*\r?\n([\s\S]*?)(?=^## |$(?![\s\S]))/gm)].map(m => {
    const field = (name: string) => new RegExp(`^### ${name}\\s*\\n([\\s\\S]*?)(?=^#{1,3} |$(?![\\s\\S]))`, 'm').exec(m[2]!)?.[1]?.trim() || '';
    const title = field('Title'), introduction = field('Introduction'), prompt = field('Prompt');
    const spec = JSON.parse(field('Parameters'));
    if (!title || !introduction || !prompt || !Number.isInteger(spec.duration) || spec.duration <= 0 || typeof spec.ratio !== 'string' || !/^[1-9]\d*:[1-9]\d*$/.test(spec.ratio) || !['480p','720p','1080p','4k'].includes(spec.resolution) || !['text','image','first-last'].includes(spec.mode) || !Array.isArray(spec.references) || spec.references.some((id: unknown) => typeof id !== 'string') || typeof spec.audio !== 'boolean') throw new Error(`Invalid video specification: ${m[1]}`);
    if (spec.references.length !== (spec.mode === 'text' ? 0 : spec.mode === 'image' ? 1 : 2)) throw new Error(`Invalid video references: ${m[1]}`);
    return { id: m[1]!, kind: 'video', title, introduction, prompt, size: spec.ratio, duration: spec.duration, ratio: spec.ratio, resolution: spec.resolution, mode: spec.mode, references: spec.references, audio: spec.audio };
  });
}
export const projectImageReference = (id: string) => /^(?:artifacts|inputs\/user-assets|references)\/[a-zA-Z0-9._-]+\.(?:png|jpe?g|webp)$/i.test(id);
export async function validateVideoReferences(root: string, markdown: string) {
  for (const video of plannedVideos(markdown)) for (const id of video.references) if (projectImageReference(id)) { const bytes=await readFile(await physicalRunFile(root,id)); if(!imageDimensions(bytes)) throw new Error(`Invalid video reference image: ${id}`); }
}
export function plannedWorks(markdown: string): Array<PlannedImage | PlannedVideo> {
  const images = plannedImages(markdown), videos = plannedVideos(markdown);
  const legacy = /^## Showcase videos[ \t]*\r?\n([\s\S]*?)(?=^## |$(?![\s\S]))/m.exec(markdown)?.[1] ?? '';
  const retained = [...legacy.matchAll(/^- ([a-zA-Z0-9_-]+): (.+)$/gm)].filter(m => !videos.some(v => v.id === m[1])).map(m => ({id:m[1]!,kind:'video' as const,introduction:m[2]!,size:'',prompt:''}));
  const works = [...images, ...videos, ...retained];
  if (!works.length || new Set(works.map(w => w.id)).size !== works.length) throw new Error('Design must contain distinct valid image/video sections');
  for (const v of videos) for (const ref of v.references) if (!images.some(i => i.id === ref) && !projectImageReference(ref)) throw new Error(`Video ${v.id} must reference a planned image: ${ref}`);
  return works;
}
export function validateVideoPlan(markdown: string, env: NodeJS.ProcessEnv = process.env) {
  plannedWorks(markdown); // Keep validation even though its return value is unused.
  const videos = plannedVideos(markdown);
  if (!videos.length) return;
  const c = videoSettings(env);
  if (!c.enabled || !c.key || !c.model) throw new Error('Configure and enable the video model in Settings before planning videos.');
  if (videos.length > Number(c.get('MAX_COUNT')) || videos.reduce((s,v) => s + v.duration, 0) > Number(c.get('MAX_TOTAL_SECONDS'))) throw new Error('Video plan exceeds the configured count/duration budget.');
  for (const v of videos) {
    const capability = v.mode === 'text' ? 'textToVideo' : v.mode === 'image' ? 'imageToVideo' : 'firstLastFrame';
    if (c.capabilities[capability] === false || (v.mode !== 'text' && c.capabilities[capability] !== true)) throw new Error(`Video mode is unsupported or unverified: ${v.mode}`);
    if (v.audio && c.capabilities.audio !== true) throw new Error('Video audio generation is unsupported or unverified.');
    for (const [key,value] of [['durations',v.duration],['ratios',v.ratio],['resolutions',v.resolution]] as const) {
      const allowed = c.capabilities[key] as Array<string | number> | undefined;
      if (allowed && !allowed.includes(value)) throw new Error(`Unsupported video ${key}: ${value}`);
    }
  }
}
