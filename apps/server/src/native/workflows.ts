import { readArtifactPoster } from './artifact-poster.js';
import { generateVideo } from '../video-tasks.js';
import { inspectVideo } from '../video-media.js';
import { videoSpecification } from './video.js';
import { createHash } from 'node:crypto';
import { readFile, mkdir, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { imageEndpoints } from '@dreamatic/project-data/image-endpoints';
import { physicalRunFile } from '@dreamatic/project-data';
import { CONFIG_FIELDS } from '../config-store.js';
import { requestImage } from '../image-request.js';
import { atomicWrite } from './io.js';
import type { Artifact, Workflow } from './builder.js';
const setting = (key: string) => process.env[key]?.trim() || CONFIG_FIELDS.find(f => f.key === key)?.defaultValue || '';
export const byteHash = (value: Buffer | string) => createHash('sha256').update(value).digest('hex');
const escape = (value: unknown) => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
/** Workflows consume structured specifications; no Markdown plan parsing or model scheduling. */
export function nativeWorkflows(root: string, taskId: string, imageRequest: typeof requestImage = requestImage, videoRequest: typeof generateVideo = generateVideo): Record<string, Workflow> {
  if (!/^[\w-]+$/.test(taskId)) throw new Error('Invalid task ID');
  const output = async (id: string, extension: string, bytes: Buffer, type: string): Promise<Record<string, Artifact>> => {
    const digest = byteHash(bytes), path = `artifacts/native-${taskId}-${id}-${digest.slice(0, 16)}.${extension}`;
    await mkdir(join(root, 'artifacts'), { recursive: true });
    if (await realpath(join(root, 'artifacts')) !== join(await realpath(root), 'artifacts')) throw new Error('Artifact directory must not be a symlink');
    await atomicWrite(join(root, path), bytes);
    return { file: { path, digest, type } };
  };
  const verify: Workflow['verify'] = async (node, outputs) => {
    try {
      const file = outputs.file; if (!file || !/^artifacts\/native-[\w.-]+$/.test(file.path)) return false;
      const bytes = await readFile(await physicalRunFile(root, file.path));
      if (!bytes.length || byteHash(bytes) !== file.digest) return false;
      if (node.kind === 'image') { const meta = await sharp(bytes).metadata(); return meta.width === node.contentSpec.width && meta.height === node.contentSpec.height; }
      if (node.kind === 'video') { await readArtifactPoster(root, file); const meta = await inspectVideo(await physicalRunFile(root, file.path)); return Math.abs(meta.duration - Number(node.contentSpec.duration)) <= 1 && Math.min(meta.width, meta.height) === Number(String(node.contentSpec.resolution).replace('p', '')) && Math.abs(meta.width / meta.height - String(node.contentSpec.ratio).split(':').map(Number).reduce((a, b) => a / b)) < 0.02; }
      return node.kind === 'showcase' ? bytes.toString('utf8').includes('</html>') : true;
    } catch { return false; }
  };
  const videoExecute: Workflow['execute'] = async (node, _inputs, signal) => {
    const request = videoSpecification(node);
    const task = await videoRequest({ root, id: `native-${taskId}-${node.id}`, request, signal });
    if (task.status !== 'succeeded' || !task.path || !task.digest) throw new Error('Video task not successfully completed');
    const bytes = await readFile(await physicalRunFile(root, task.path));
    if (byteHash(bytes) !== task.digest) throw new Error('Video task bytes changed');
    const result = await output(node.id, 'mp4', bytes, 'video');
    const posterBytes = await readArtifactPoster(root, task);
    if (posterBytes) {
      const poster = await output(node.id + '-poster', 'jpg', await sharp(posterBytes).jpeg().toBuffer(), 'image');
      result.file!.posterPath = poster.file!.path;
      result.file!.posterDigest = poster.file!.digest;
    }
    return result;
  };
  return {
    document: { version: '1', verify, async execute(node) { return output(node.id, 'md', Buffer.from(String(node.contentSpec.content)), 'markdown'); } },
    image: { version: '1', verify, async execute(node, _inputs, signal, context) {
      const result = await imageRequest({ url: imageEndpoints(process.env).generation.url, apiKey: setting('DREAMATIC_IMAGE_API_KEY') || setting('DREAMATIC_API_KEY'), model: setting('DREAMATIC_IMAGE_MODEL'), prompt: String(node.contentSpec.prompt), size: `${node.contentSpec.width}x${node.contentSpec.height}`, responseFormat: setting('DREAMATIC_IMAGE_RESPONSE_FORMAT'), timeoutMs: Number(setting('DREAMATIC_IMAGE_TIMEOUT_MS')), bodyIdleTimeoutMs: Number(setting('DREAMATIC_IMAGE_BODY_IDLE_TIMEOUT_MS')), maxResponseBytes: Number(setting('DREAMATIC_IMAGE_RESPONSE_MAX_BYTES')), signal, ...(context ? { onUsage: context.recordUsage } : {}) });
      if (context && result.usage !== undefined) await context.recordUsage(result.usage);
      return output(node.id, 'png', await sharp(result.bytes).png().toBuffer(), 'image');
    } },
    video: { version: '1', verify, execute: videoExecute, reconcile: videoExecute },
    showcase: { version: '1', verify, async execute(node, inputs) {
      const sections: string[] = [];
      for (const [name, file] of Object.entries(inputs)) {
        const bytes = await readFile(await physicalRunFile(root, file.path));
        if (byteHash(bytes) !== file.digest) throw new Error('Showcase input changed');
        const posterBytes = file.type === 'video' ? await readArtifactPoster(root, file) : undefined;
        const poster = posterBytes ? ` poster="${escape('../' + file.posterPath)}"` : '';
        const src = '../' + file.path;
        sections.push(file.type === 'video' ? `<figure><video controls preload="metadata"${poster} src="${escape(src)}" aria-label="${escape(name)}"></video><figcaption>${escape(name)}</figcaption></figure>` : file.type === 'image' ? `<figure><img src="${escape(src)}" alt="${escape(name)}" loading="lazy"><figcaption>${escape(name)}</figcaption></figure>` : `<section><h2>${escape(name)}</h2><pre>${escape(bytes.toString('utf8'))}</pre></section>`);
      }
      const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'"><title>${escape(node.contentSpec.title)}</title><style>body{margin:0;background:#f2f0e9;color:#252821;font:18px/1.8 Georgia,serif}main{max-width:1120px;margin:auto;padding:8vw 6vw}header{border-bottom:1px solid #bac0b3;margin-bottom:5rem;padding-bottom:3rem}h1{font-size:clamp(2.5rem,7vw,6rem);line-height:1.1;letter-spacing:-.04em}img,video{width:100%;height:auto;display:block}figure{margin:4rem 0}figcaption{font-size:14px;color:#646d5a}pre{white-space:pre-wrap;font:inherit;overflow-wrap:anywhere}section{margin:4rem 0}</style></head><body><main><header><h1>${escape(node.contentSpec.title)}</h1><p>${escape(node.contentSpec.content)}</p></header>${sections.join('')}</main></body></html>`;
      return output(node.id, 'html', Buffer.from(html), 'html');
    } },
  };
}
