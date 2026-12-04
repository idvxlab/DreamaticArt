import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { physicalRunFile } from '@dreamatic/project-data';
import sharp from 'sharp';
export interface PosterReference { posterPath?: string; posterDigest?: string }
/** A poster is a companion file, not a new design deliverable or model-generated decision. */
export async function readArtifactPoster(root: string, artifact: PosterReference): Promise<Buffer | undefined> {
  if (artifact.posterPath === undefined && artifact.posterDigest === undefined) return;
  if (typeof artifact.posterPath !== 'string' || !/^artifacts\/[a-zA-Z0-9_.-]+\.(jpg|jpeg|png|webp)$/.test(artifact.posterPath) || typeof artifact.posterDigest !== 'string' || !/^[a-f0-9]{64}$/.test(artifact.posterDigest)) throw new Error('Invalid artifact poster reference');
  const bytes = await readFile(await physicalRunFile(root, artifact.posterPath));
  if (bytes.length > 20 * 1024 * 1024 || createHash('sha256').update(bytes).digest('hex') !== artifact.posterDigest) throw new Error('Artifact poster changed');
  const image = sharp(bytes, { limitInputPixels: 16777216 });
  const meta = await image.metadata();
  if (!meta.width || !meta.height || !['jpeg', 'png', 'webp'].includes(meta.format ?? '')) throw new Error('Invalid artifact poster image');
  await image.raw().toBuffer();
  return bytes;
}

/** Native manifest projection for existing media browsers; invalid references grant no visibility. */
export async function nativeVideoPosters(root: string): Promise<Array<{ path: string; posterPath: string }>> {
  const source = await readFile(await physicalRunFile(root, 'manifest.json'), 'utf8').catch((error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT') return ''; throw error; });
  if (!source) return [];
  const manifest = JSON.parse(source);
  if (manifest.engine !== 'dreamatic-native' || !Array.isArray(manifest.artifacts)) return [];
  const result: Array<{ path: string; posterPath: string }> = [];
  for (const artifact of manifest.artifacts) {
    if (artifact.kind !== 'video' || typeof artifact.path !== 'string' || !/^artifacts\/native-[\w.-]+\.(mp4|webm|mov)$/.test(artifact.path)) continue;
    if (await readArtifactPoster(root, artifact)) result.push({ path: artifact.path, posterPath: artifact.posterPath });
  }
  return result;
}
