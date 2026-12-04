import { videoSettings } from '../video-config.js';
import type { Plan, ArtifactNode } from './contracts.js';
export function nativeVideoAvailable(env = process.env): boolean {
  const c = videoSettings(env);
  return Boolean(c.enabled && c.key && c.model && ['seedance', 'newapi-video'].includes(c.get('PROVIDER')) && c.capabilities.textToVideo !== false);
}
export function videoSpecification(node: ArtifactNode, env = process.env) {
  const c = videoSettings(env), s = node.contentSpec;
  if (!nativeVideoAvailable(env)) throw new Error('Text-to-video capability unavailable');
  if (typeof s.prompt !== 'string' || !s.prompt.trim() || s.mode !== 'text' || node.inputs.length) throw new Error('Native video currently supports explicit text mode without reference inputs');
  const duration = Number(s.duration), ratio = String(s.ratio ?? ''), resolution = String(s.resolution ?? '');
  if (!Number.isInteger(duration) || duration < 1 || duration > Number(c.get('MAX_TOTAL_SECONDS')) || !/^\d+:\d+$/.test(ratio) || !['480p','720p','1080p'].includes(resolution)) throw new Error('Invalid video parameters');
  if (c.capabilities.durations && !c.capabilities.durations.includes(duration) || c.capabilities.ratios && !c.capabilities.ratios.includes(ratio) || c.capabilities.resolutions && !c.capabilities.resolutions.includes(resolution)) throw new Error('Video parameters conflict with declared capability');
  return { content: [{ type: 'text', text: s.prompt }], duration, ratio, resolution, generate_audio: false, watermark: false };
}
export function validateVideoPlan(plan: Plan, env = process.env): void {
  const videos = plan.nodes.filter(n => n.kind === 'video'), c = videoSettings(env);
  if (videos.length > Number(c.get('MAX_COUNT'))) throw new Error('Video count budget exceeded');
  let duration = 0;
  for (const video of videos) duration += videoSpecification(video, env).duration;
  if (duration > Number(c.get('MAX_TOTAL_SECONDS'))) throw new Error('Total video duration budget exceeded');
}

export function videoPlanningContext(): string {
  const c = videoSettings();
  return `# Video capability and budget\n\nAvailable: ${nativeVideoAvailable()}\nMode: text only; no audio or references\nRequested defaults (not detected support): ${c.get('DEFAULT_DURATION')} seconds, ${c.get('DEFAULT_RATIO')}, ${c.get('DEFAULT_RESOLUTION')}\nCount limit: ${c.get('MAX_COUNT')}\nTotal seconds limit: ${c.get('MAX_TOTAL_SECONDS')}\nDeclared durations: ${c.capabilities.durations?.join(', ') ?? 'unknown'}\nDeclared ratios: ${c.capabilities.ratios?.join(', ') ?? 'unknown'}\nDeclared resolutions: ${c.capabilities.resolutions?.join(', ') ?? 'unknown'}\n`;
}
