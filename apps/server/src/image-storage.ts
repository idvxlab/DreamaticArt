import sharp from 'sharp';

export const IMAGE_STORAGE_DEFAULTS = { format: 'jpg', quality: 85 } as const;
export function imageStorageSettings(env: NodeJS.ProcessEnv = process.env) {
  const format = env.DREAMATIC_IMAGE_SAVE_FORMAT?.trim() || IMAGE_STORAGE_DEFAULTS.format;
  const raw = env.DREAMATIC_IMAGE_JPEG_QUALITY?.trim() || String(IMAGE_STORAGE_DEFAULTS.quality);
  if (!['png', 'jpg'].includes(format)) throw new Error('Image save format must be png or jpg');
  const quality = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isInteger(quality) || quality < 1 || quality > 100) throw new Error('JPG quality must be an integer between 1 and 100');
  return { format: format as 'png' | 'jpg', quality };
}
/** Encode only newly produced assets; callers retain historical files and cached results. */
export async function encodeGeneratedImage(input: Buffer, env: NodeJS.ProcessEnv = process.env, signal?: AbortSignal) {
  const settings = imageStorageSettings(env);
  signal?.throwIfAborted();
  try {
    const image = sharp(input, { limitInputPixels: 40_000_000, animated: false });
    const metadata = await image.metadata();
    if (!['png', 'jpeg', 'webp'].includes(metadata.format ?? '') || (metadata.pages ?? 1) > 1) throw new Error('Unsupported image');
    // An alpha channel can be fully opaque: only real transparency requires PNG.
    const transparent = metadata.hasAlpha ? !(await image.stats()).isOpaque : false;
    const extension = transparent ? 'png' : settings.format;
    const bytes = extension === 'png' && metadata.format === 'png'
      ? input
      : await image.clone()[extension === 'jpg' ? 'jpeg' : 'png'](extension === 'jpg' ? { quality: settings.quality, chromaSubsampling: '4:4:4' } : {}).toBuffer();
    signal?.throwIfAborted();
    return { bytes, extension, mimeType: extension === 'jpg' ? 'image/jpeg' : 'image/png', transparent };
  } catch (error) {
    signal?.throwIfAborted();
    throw new Error('The image provider returned an invalid image, or PNG/JPG encoding failed', { cause: error });
  }
}
