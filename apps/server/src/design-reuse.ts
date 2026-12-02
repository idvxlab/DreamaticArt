import { createHash } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { physicalRunFile } from '@dreamatic/project-data';
import { plannedImages, type PlannedImage } from './design-images.js';

const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
export const imagePlanSignature = (image: PlannedImage) => hash(JSON.stringify([image.id, image.size, image.prompt]));
const text = (message: any): string => typeof message.content === 'string' ? message.content : Array.isArray(message.content) ? message.content.filter((item: any) => item.type === 'text').map((item: any) => item.text).join('') : '';
async function sessions(root: string, stage: string) {
  const folder = join(root, 'sessions', stage);
  const files = await readdir(folder).catch(() => [] as string[]);
  return Promise.all(files.filter(file => file.endsWith('.jsonl')).map(async file => {
    const rows: any[] = [];
    for (const line of (await readFile(join(folder, file), 'utf8')).split('\n')) {
      try { rows.push(JSON.parse(line)); } catch { /* Ignore incomplete historical tails. */ }
    }
    return rows;
  }));
}
/** Old config-dependent checkpoints need evidence of the original content inputs, not just a matching filename. */
export async function historicalStageMatches(root: string, stage: string, request: string, attachments: Array<{data: string; mimeType: string}>, prior: string[], rawOutput: string) {
  const paths = ['intent.md', 'research.md', 'design.md'];
  const prefix = `User request:\n${request}\n\n${prior.map((doc, i) => `--- ${paths[i]} ---\n${doc}`).join('\n\n')}\n\n`;
  for (const rows of await sessions(root, stage)) {
    let inputsMatch = false;
    for (const row of rows) {
      const message = row.message;
      if (!message) continue;
      if (message.role === 'user') {
        const images = Array.isArray(message.content) ? message.content.filter((item: any) => item.type === 'image').map((item: any) => ({data: item.data, mimeType: item.mimeType})) : [];
        const expected = stage === 'builder' ? [] : attachments.map(image => ({data: image.data.replace(/^data:[^,]+,/, ''), mimeType: image.mimeType}));
        inputsMatch = text(message).startsWith(prefix) && JSON.stringify(images) === JSON.stringify(expected);
      }
      if (inputsMatch && message.role === 'assistant' && message.stopReason === 'stop' && text(message).trim() === rawOutput.trim()) return true;
    }
  }
  return false;
}
export interface ReusableImage {
  kind?: 'image' | 'video'; path: string; digest: string; signature: string; planSignature?: string;
}
/** Reconstruct old image provenance from the latest successful tool receipt and its exact design plan. */
export async function legacyImagePlans(root: string): Promise<Map<string, {signature: string; at: number}>> {
  const result = new Map<string, {signature: string; at: number}>();
  for (const rows of await sessions(root, 'builder')) {
    let images: PlannedImage[] = [];
    for (const row of rows) {
      const message = row.message;
      if (!message) continue;
      if (message.role === 'user') {
        const input = text(message), marker = '--- design.md ---\n', start = input.indexOf(marker);
        if (start < 0) { images = []; continue; }
        const design = input.slice(start + marker.length).split(/\n\n(?=Verified supported sizes within current budget|Model size capability is UNKNOWN|Unverified ceiling|Reference verification report|Exhibition material inventory|Video configuration and budget)/)[0]!;
        try { images = plannedImages(design); } catch { images = []; }
      }
      if (message.role !== 'toolResult' || message.toolName !== 'image_generate' || message.isError) continue;
      const at = Number(message.timestamp) || Date.parse(row.timestamp);
      if (!Number.isFinite(at)) continue;
      for (const image of images) {
        const saved = Array.isArray(message.details?.saved) ? message.details.saved.includes(image.id) : text(message).includes(`${image.id}: dreamatic-image:${image.id}`);
        if (saved && at > (result.get(image.id)?.at ?? 0)) result.set(image.id, {signature: imagePlanSignature(image), at});
      }
    }
  }
  return result;
}
export async function reusableImage(root: string, image: PlannedImage, record: ReusableImage | undefined, legacy: Map<string, {signature: string; at: number}>, legacySignature?: string) {
  if (!record || record.kind === 'video' || !record.digest) return false;
  const expected = imagePlanSignature(image), evidence = legacy.get(image.id);
  const matchesOldSignature = Boolean(legacySignature && record.signature === legacySignature);
  if (record.planSignature ? record.planSignature !== expected : !matchesOldSignature && evidence?.signature !== expected) return false;
  try {
    const path = await physicalRunFile(root, record.path);
    if (!record.planSignature && !matchesOldSignature && (await stat(path)).mtimeMs > evidence!.at + 1000) return false;
    if (hash(await readFile(path)) !== record.digest) return false;
    record.planSignature = expected;
    return true;
  } catch { return false; }
}
