/** Ark and the New API video/generations contract are separate wire protocols. */
export type VideoProtocol = 'seedance' | 'newapi-video';
const record = (value: unknown): Record<string, any> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {};
export function videoEndpoint(base: string, protocol: VideoProtocol) {
  return `${base.replace(/\/$/, '')}/${protocol === 'newapi-video' ? 'video/generations' : 'contents/generations/tasks'}`;
}
export function videoRequest(request: Record<string, unknown>, model: string, protocol: VideoProtocol) {
  if (protocol === 'seedance') return { ...request, model };
  const { content, duration, ...metadata } = request;
  if (!Array.isArray(content)) throw new Error('New API video generation requires content.');
  const texts: string[] = [], images: string[] = [];
  for (const item of content.map(record)) {
    if (item.type === 'text' && typeof item.text === 'string') texts.push(item.text);
    else if (item.type === 'image_url' && ['first_frame', 'last_frame'].includes(item.role) && typeof item.image_url?.url === 'string') images.push(item.image_url.url);
    else throw new Error('The documented New API video endpoint supports text and first/last-frame images only. Use the native Seedance protocol for other verified capabilities.');
  }
  return { model, prompt: texts.join('\n\n'), duration, ...(images.length ? { images } : {}), metadata };
}
export function normalizeVideoTask(response: unknown) {
  const envelope = record(response);
  const task = typeof envelope.status === 'string' || typeof envelope.task_id === 'string' || typeof envelope.id === 'string' ? envelope : record(envelope.data);
  const inner = record(task.data), content = record(task.content), innerContent = record(inner.content);
  const rawStatus = typeof task.status === 'string' ? task.status : '';
  const states: Record<string, 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'> = {
    QUEUED: 'queued', PENDING: 'queued', SUBMITTED: 'queued', CREATED: 'queued', NOT_START: 'queued', IN_QUEUE: 'queued', WAITING: 'queued',
    RUNNING: 'running', PROCESSING: 'running', IN_PROGRESS: 'running',
    SUCCESS: 'succeeded', SUCCEED: 'succeeded', SUCCEEDED: 'succeeded', COMPLETED: 'succeeded',
    FAILURE: 'failed', FAILED: 'failed', ERROR: 'failed', EXPIRED: 'failed',
    CANCELLED: 'cancelled', CANCELED: 'cancelled',
  };
  const state = states[rawStatus.trim().toUpperCase()];
  const progress = typeof task.progress === 'number' ? task.progress : typeof task.progress === 'string' && /^\d+(?:\.\d+)?%?$/.test(task.progress.trim()) ? Number.parseFloat(task.progress) : undefined;
  // Prefer the unsigned-auth official URL, including native task data inside the relay envelope.
  const urls = [record(task.metadata).url, record(inner.metadata).url, content.video_url, innerContent.video_url, task.url, inner.url, task.result_url];
  const url = urls.find(value => typeof value === 'string' && value.trim());
  const id = task.task_id ?? task.id;
  const error = task.fail_reason || record(task.error).message || (typeof task.error === 'string' ? task.error : '') || envelope.message;
  return { id: typeof id === 'string' ? id : undefined, state, rawStatus,
    ...(progress !== undefined && Number.isFinite(progress) && progress >= 0 && progress <= 100 ? { progress } : {}),
    url: typeof url === 'string' ? url : undefined, error: typeof error === 'string' ? error.slice(0, 1200) : undefined };
}
