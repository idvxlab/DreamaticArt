import { videoSettings } from './video-config.js';

/** Keep deliverable IDs stable when the video service cannot execute a new plan. */
export function imageOnlyDesign(markdown: string, size: string, retainedVideoIds: ReadonlySet<string> = new Set()) {
  return markdown.replace(/^## Video: ([a-zA-Z0-9_-]+)[^\S\r\n]*\r?\n([\s\S]*?)(?=^## |$(?![\s\S]))/gm, (section, id: string, body: string) => {
    if (retainedVideoIds.has(id)) return section;
    const field = (name: string) => new RegExp(`^### ${name}[^\\S\\r\\n]*\\r?\\n([\\s\\S]*?)(?=^#{1,3} |$(?![\\s\\S]))`, 'm').exec(body)?.[1]?.trim() || '';
    return `## Image: ${id}\n### Introduction\n${field('Introduction') || field('Title') || id}\n### Size\n${size}\n### Prompt\nCreate one still key visual expressing the following concept. Depict a single decisive moment with a coherent composition, preserving the subject, setting and visual identity. Translate motion and camera directions into static visual cues.\n${field('Prompt') || field('Title') || id}\n\n`;
  });
}
export function videoAvailable(env: NodeJS.ProcessEnv = process.env) {
  const c = videoSettings(env);
  return c.enabled && Boolean(c.model && c.key);
}
