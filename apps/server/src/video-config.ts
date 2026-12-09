/** Seedance Ark v3 protocol. Limits are declarations scoped to the exact endpoint/model. */
export const VIDEO_DEFAULTS: Record<string, string> = {
  ENABLED: 'false', PROVIDER: 'seedance', BASE_URL: 'https://ark.cn-beijing.volces.com/api/v3', API_KEY: '', MODEL: '',
  FAMILY: 'unknown', DEFAULT_DURATION: '5', DEFAULT_RATIO: '16:9', DEFAULT_RESOLUTION: '720p', DEFAULT_AUDIO: 'true', MAX_COUNT: '4', MAX_TOTAL_SECONDS: '40',
  CONCURRENCY: '1', POLL_MS: '5000', TIMEOUT_MS: '1800000', RETRY_ATTEMPTS: '3', MAX_BYTES: '104857600', CAPABILITIES: '',
  FFMPEG_PATH: '', FFPROBE_PATH: '',
};
export interface VideoCapabilities {
  textToVideo?: boolean; imageToVideo?: boolean; videoReference?: boolean; videoEdit?: boolean; extend?: boolean;
  firstLastFrame?: boolean; audio?: boolean; durations?: number[]; ratios?: string[]; resolutions?: string[];
}
export function videoCapabilities(raw: string): VideoCapabilities {
  if (!raw) return {};
  const data = JSON.parse(raw);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Video capabilities must be an object');
  const booleans = ['textToVideo','imageToVideo','videoReference','videoEdit','extend','firstLastFrame','audio'];
  for (const [key, value] of Object.entries(data)) {
    if (booleans.includes(key)) { if (typeof value !== 'boolean') throw new Error(`Invalid video capability: ${key}`); }
    else if (['durations','ratios','resolutions'].includes(key)) {
      if (!Array.isArray(value) || !value.length || value.some(v => key === 'durations' ? !Number.isInteger(v) || v <= 0 : typeof v !== 'string' || !v.trim())) throw new Error(`Invalid video capability: ${key}`);
    } else throw new Error(`Unknown video capability: ${key}`);
  }
  return data;
}
export function videoSettings(env: NodeJS.ProcessEnv = process.env) {
  const get = (key: string) => env[`DREAMATIC_VIDEO_${key}`]?.trim() || VIDEO_DEFAULTS[key] || '';
  // Explicit endpoint+model binding prevents stale declarations after switching providers/models.
  const raw = get('CAPABILITIES');
  let capabilities: VideoCapabilities = {};
  if (raw) {
    const declaration = JSON.parse(raw);
    videoCapabilities(JSON.stringify(declaration.capabilities));
    if (declaration.baseUrl === get('BASE_URL') && declaration.model === get('MODEL')) capabilities = declaration.capabilities;
  }
  return { get, enabled: get('ENABLED') === 'true', base: get('BASE_URL').replace(/\/$/, ''), model: get('MODEL'), key: get('API_KEY'), defaultAudio: get('DEFAULT_AUDIO') === 'true' && capabilities.audio === true, capabilities };
}
export function seedance25(model: string, family: string) { return family === 'seedance-2.5' || /seedance[-_. ]?2[-_.]5/i.test(model); }
export function videoContext(env: NodeJS.ProcessEnv = process.env) {
  const c = videoSettings(env);
  return JSON.stringify({ enabled: c.enabled && Boolean(c.key && c.model), model: c.model, family: c.get('FAMILY'), capabilities: c.capabilities,
    defaults: { duration: c.get('DEFAULT_DURATION'), ratio: c.get('DEFAULT_RATIO'), resolution: c.get('DEFAULT_RESOLUTION'), audio: c.defaultAudio },
    budget: { count: Number(c.get('MAX_COUNT')), seconds: Number(c.get('MAX_TOTAL_SECONDS')) },
    policy: c.enabled && Boolean(c.key && c.model) ? 'Video generation is available. For new videos use defaults.audio unless the user requests otherwise. When audio is enabled, describe appropriate synchronized sound in the prompt. Preserve audio state when editing existing videos.' : 'Video generation is unavailable. Continue with image-only design and delivery, including when video was requested. Do not ask the user to configure video or pause the workflow. Do not plan new videos or call model-based video tools. Preserve existing video assets when reusing materials.',
    note: 'Defaults and budgets are requests, not verified model support. Unknown optional capabilities must not be assumed.' });
}
