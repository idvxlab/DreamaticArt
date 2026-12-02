import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const require = createRequire(import.meta.url);
function binary(name: 'ffmpeg' | 'ffprobe') {
  const override = process.env[`DREAMATIC_VIDEO_${name.toUpperCase()}_PATH`];
  if (override) return override;
  try { return name === 'ffmpeg' ? require('@ffmpeg-installer/ffmpeg').path : require('@ffprobe-installer/ffprobe').path; }
  catch { return name; }
}
export function mediaCommand(name: 'ffmpeg' | 'ffprobe', args: string[], signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => execFile(binary(name), args, { signal, timeout: 120000, maxBuffer: 2 * 1024 * 1024 }, (error, stdout) => {
    if (error) reject(new Error(signal?.aborted ? 'Media processing cancelled.' : `Video processing failed. Ensure ${name} is installed or configure its executable path.`));
    else resolve(stdout);
  }));
}
export async function inspectVideo(path: string, signal?: AbortSignal) {
  const data = JSON.parse(await mediaCommand('ffprobe', ['-v','error','-show_streams','-show_format','-of','json',path], signal));
  const video = data.streams?.find((s: { codec_type: string }) => s.codec_type === 'video');
  const duration = Number(data.format?.duration);
  if (!video || !Number.isFinite(duration) || duration <= 0 || !Number.isInteger(video.width) || video.width <= 0 || !Number.isInteger(video.height) || video.height <= 0) throw new Error('Invalid or undecodable video output.');
  if (video.width*video.height > 16777216) throw new Error('Video exceeds the 16 megapixel processing budget.');
  // Decode every frame: header probing alone does not validate the media payload.
  await mediaCommand('ffmpeg', ['-v','error','-xerror','-i',path,'-map','0:v:0','-f','null','-'], signal);
  return { width: video.width as number, height: video.height as number, duration, audio: data.streams.some((s: { codec_type: string }) => s.codec_type === 'audio') };
}
export async function videoPoster(path: string, destination: string, time = 0, signal?: AbortSignal) {
  if (!Number.isFinite(time) || time < 0) throw new Error('Invalid cover time.');
  await mediaCommand('ffmpeg', ['-v','error','-y','-ss',String(time),'-i',path,'-frames:v','1','-update','1',destination], signal);
  if (!(await readFile(destination)).length) throw new Error('Video cover was not produced.');
}
export interface VideoEditOptions { operation: 'regenerate' | 'modify' | 'trim' | 'mute' | 'cover' | 'image-to-video'; start?: number; end?: number; coverTime?: number; duration?: number; ratio?: string; resolution?: string; audio?: boolean }
export function validateVideoEdit(value: VideoEditOptions) {
  if (!value || !['regenerate','modify','trim','mute','cover','image-to-video'].includes(value.operation)) throw new Error('Select a valid video operation.');
  for (const key of ['start','end','coverTime','duration'] as const) if (value[key] !== undefined && (!Number.isFinite(value[key]) || value[key]! < 0)) throw new Error(`Invalid video ${key}.`);
  if (value.operation === 'trim' && (value.start === undefined || value.end === undefined || value.end <= value.start)) throw new Error('Trim requires start and end seconds.');
}
export async function localVideoEdit(bytes: Buffer, options: VideoEditOptions, signal: AbortSignal) {
  validateVideoEdit(options);
  const folder = await mkdtemp(join(tmpdir(), 'dreamatic-video-'));
  try {
    const input = join(folder,'input'), output = join(folder,'output.mp4'), poster = join(folder,'poster.jpg');
    await writeFile(input, bytes);
    const metadata = await inspectVideo(input, signal);
    if ((options.end ?? 0) > metadata.duration || (options.coverTime ?? 0) >= metadata.duration) throw new Error('Video time is outside the source duration.');
    if (options.operation === 'cover') await writeFile(output, bytes);
    else await mediaCommand('ffmpeg', ['-v','error','-y','-i',input, ...(options.operation === 'trim' ? ['-ss',String(options.start),'-t',String(options.end! - options.start!)] : []), '-map','0:v:0',...(options.operation === 'mute' ? ['-an'] : ['-map','0:a?']),'-c:v','libx264','-preset','fast','-crf','18','-pix_fmt','yuv420p',...(options.operation === 'mute' ? [] : ['-c:a','aac']),'-movflags','+faststart',output], signal);
    const actual = await inspectVideo(output, signal);
    await videoPoster(output,poster,options.operation === 'cover' ? options.coverTime ?? 0 : 0,signal);
    return { bytes: await readFile(output), poster: await readFile(poster), metadata: actual };
  } finally { await rm(folder,{recursive:true,force:true}); }
}
