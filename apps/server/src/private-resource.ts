import { createHash } from 'node:crypto';
import { open } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import sharp from 'sharp';
import { mediaRange } from './media-range.js';

/** Called only after authentication, tenant/path checks and any receipt validation. */
export function privateNotModified(req: IncomingMessage, res: ServerResponse, etag: string): boolean {
  res.setHeader('Cache-Control', 'private, no-cache');
  const vary = String(res.getHeader('Vary') ?? '').split(',').map(value => value.trim()).filter(Boolean);
  if (!vary.some(value => value.toLowerCase() === 'cookie')) vary.push('Cookie');
  res.setHeader('Vary', vary.join(', '));
  res.setHeader('ETag', etag);
  const tags = String(req.headers['if-none-match'] ?? '').split(',').map(value => value.trim().replace(/^W\//, ''));
  if (tags.includes('*') || tags.includes(etag.replace(/^W\//, ''))) {
    res.writeHead(304); res.end(); return true;
  }
  return false;
}

export function thumbnailWidth(req: IncomingMessage): number | undefined {
  const value = new URL(req.url ?? '/', 'http://localhost').searchParams.get('w');
  if (value === null) return;
  if (!['320', '640', '960', '1280'].includes(value)) throw new Error('Unsupported thumbnail width');
  return Number(value);
}
const thumbnails = new Map<string, Buffer>();
const pending = new Map<string, Promise<Buffer>>();
let cachedBytes = 0, encoders = 0, retainedInputs = 0;
const waiters: Array<() => void> = [];
async function thumbnail(bytes: Buffer, type: string, width: number) {
  if (!/^image\/(png|jpeg|webp|gif)$/.test(type) || bytes.length > 64 * 1024 * 1024) throw new Error('Unsupported thumbnail source');
  const key = createHash('sha256').update(bytes).update(String(width)).digest('hex');
  const cached = thumbnails.get(key);
  if (cached) { thumbnails.delete(key); thumbnails.set(key, cached); return cached; }
  const active = pending.get(key); if (active) return active;
  // Reject excess work rather than allowing unbounded native encoders/queued buffers.
  if (pending.size >= 16 || retainedInputs + bytes.length > 64 * 1024 * 1024) throw new Error('Thumbnail service busy; retry later');
  retainedInputs += bytes.length;
  const task = (async () => {
    if (encoders >= 2) await new Promise<void>(resolve => waiters.push(resolve));
    else encoders++;
    try {
      const result = await sharp(bytes, { limitInputPixels: 40_000_000, animated: false }).rotate().resize({width, withoutEnlargement:true}).webp({quality:78}).toBuffer();
      while (thumbnails.size && (cachedBytes + result.length > 32 * 1024 * 1024 || thumbnails.size >= 256)) {
        const first = thumbnails.keys().next().value!; cachedBytes -= thumbnails.get(first)!.length; thumbnails.delete(first);
      }
      if (result.length <= 32 * 1024 * 1024) { thumbnails.set(key, result); cachedBytes += result.length; }
      return result;
    } finally { retainedInputs -= bytes.length; const next = waiters.shift(); if (next) next(); else encoders--; }
  })();
  pending.set(key, task);
  try { return await task; } finally { pending.delete(key); }
}

export async function sendPrivateBytes(req: IncomingMessage, res: ServerResponse, bytes: Buffer, type: string): Promise<void> {
  const width = thumbnailWidth(req);
  if (width) { bytes = await thumbnail(bytes, type.split(';')[0]!, width); type = 'image/webp'; }
  const etag = '"' + createHash('sha256').update(bytes).digest('hex') + '"';
  if (privateNotModified(req, res, etag)) return;
  const video = type.startsWith('video/');
  const header = video && (!req.headers['if-range'] || req.headers['if-range'] === etag) ? req.headers.range : undefined;
  const range = header ? mediaRange(header, bytes.length) : undefined;
  if (header && !range) { res.writeHead(416, {'Content-Range':`bytes */${bytes.length}`}); res.end(); return; }
  res.setHeader('Content-Type', type);
  if (video) res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Length', range ? range.end - range.start + 1 : bytes.length);
  if (range) res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${bytes.length}`);
  res.writeHead(range ? 206 : 200);
  res.end(req.method === 'HEAD' ? undefined : range ? bytes.subarray(range.start, range.end + 1) : bytes);
}

/** Optional digest verification uses bounded memory even for large video files. */
export async function sendPrivateFile(req: IncomingMessage, res: ServerResponse, path: string, type: string, digest?: string, maxBytes = Number.MAX_SAFE_INTEGER): Promise<void> {
  const file = await open(path, 'r');
  let streaming = false;
  try {
    const info = await file.stat({bigint:true});
    if (!info.isFile()) throw new Error('Not a file');
    if (info.size > BigInt(maxBytes)) throw new Error('Media exceeds size limit');
    if (digest) {
      const hash = createHash('sha256'), chunk = Buffer.alloc(256 * 1024);
      let offset = 0;
      for (;;) {
        if (res.destroyed) throw new Error('Request closed');
        const {bytesRead} = await file.read(chunk, 0, chunk.length, offset);
        if (!bytesRead) break;
        hash.update(chunk.subarray(0, bytesRead));
        offset += bytesRead;
      }
      const after = await file.stat({bigint:true});
      if (hash.digest('hex') !== digest || after.ctimeNs !== info.ctimeNs || after.size !== info.size) throw new Error('Version file changed');
    }
    if (thumbnailWidth(req)) {
      if (info.size > 64n * 1024n * 1024n) throw new Error('Thumbnail source too large');
      const bytes = await file.readFile();
      if (digest && createHash('sha256').update(bytes).digest('hex') !== digest) throw new Error('Version file changed');
      await sendPrivateBytes(req, res, bytes, type); return;
    }
    const etag = digest ? `"${digest}"` : `W/"${info.dev}-${info.ino}-${info.size}-${info.mtimeNs}-${info.ctimeNs}"`;
    if (privateNotModified(req, res, etag)) return;
    const size = Number(info.size), video = type.startsWith('video/');
    const header = video && (!req.headers['if-range'] || (digest && req.headers['if-range'] === etag)) ? req.headers.range : undefined;
    const range = header ? mediaRange(header, size) : undefined;
    if (header && !range) { res.writeHead(416, {'Content-Range':`bytes */${size}`}); res.end(); return; }
    res.setHeader('Content-Type', type); res.setHeader('Content-Length', range ? range.end-range.start+1 : size);
    if (video) res.setHeader('Accept-Ranges','bytes');
    if (range) res.setHeader('Content-Range',`bytes ${range.start}-${range.end}/${size}`);
    res.writeHead(range ? 206 : 200);
    if (req.method === 'HEAD') { res.end(); return; }
    streaming = true;
    const stream = file.createReadStream({...range, autoClose:true});
    const cancel = () => stream.destroy(); res.once('close', cancel);
    stream.once('error', () => res.destroy()); stream.once('close', () => res.off('close', cancel));
    stream.pipe(res);
  } finally { if (!streaming) await file.close(); }
}
