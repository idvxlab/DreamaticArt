import { modelFetch, ModelTransportError, networkCode } from './model-transport.js';
/** Provider JSON transport only. Model content and handoffs use Markdown. */
export interface ModelConfig { maxTokensField?: 'max_tokens' | 'max_completion_tokens'; protocol: 'openai-completions' | 'openai-responses'; baseUrl: string; apiKey: string; model: string; maxOutputTokens: number; timeoutMs: number }
export interface ModelMessage { role: 'system' | 'user' | 'assistant'; content: string; images?: Array<{ data: string; mimeType: string }> }
export interface ModelReply { text: string; requestId?: string; usage?: Record<string, unknown> }
export async function requestModel(config: ModelConfig, messages: ModelMessage[], signal: AbortSignal, transport: typeof fetch = fetch): Promise<ModelReply> {
  if (!config.model || !config.apiKey || !Number.isSafeInteger(config.maxOutputTokens) || config.maxOutputTokens < 1 || !Number.isSafeInteger(config.timeoutMs) || config.timeoutMs < 1) throw new Error('Invalid model configuration');
  if (!['openai-completions', 'openai-responses'].includes(config.protocol)) throw new Error('Unsupported protocol');
  if (!config.baseUrl?.trim()) throw new Error('Configure reasoning provider, model and API key in System Settings');
  if (config.maxTokensField && !['max_tokens', 'max_completion_tokens'].includes(config.maxTokensField)) throw new Error('Unsupported output token field');
  const responses = config.protocol === 'openai-responses';
  const url = new URL(config.baseUrl.replace(/\/+$/, '') + (responses ? '/responses' : '/chat/completions'));
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('Invalid provider endpoint');
  let imageBytes = 0;
  for (const message of messages) for (const image of message.images ?? []) {
    if (message.role !== 'user' || !/^image\/(png|jpeg|webp|gif)$/.test(image.mimeType) || !/^[A-Za-z0-9+/]+={0,2}$/.test(image.data)) throw new Error('Invalid model image input');
    imageBytes += Buffer.byteLength(image.data, 'base64');
    if (imageBytes > 20 * 1024 * 1024) throw new Error('Model images exceed input budget');
  }
  if (messages.flatMap(m => m.images ?? []).length > 8) throw new Error('Too many model images');
  const content = (message: ModelMessage) => !message.images?.length ? message.content : [responses ? { type: 'input_text', text: message.content } : { type: 'text', text: message.content }, ...message.images.map(image => responses ? { type: 'input_image', image_url: `data:${image.mimeType};base64,${image.data}` } : { type: 'image_url', image_url: { url: `data:${image.mimeType};base64,${image.data}` } })];
  const wire = messages.map(message => ({ role: message.role, content: content(message) }));
  const combined = AbortSignal.any([signal, AbortSignal.timeout(config.timeoutMs)]);
  const response = await modelFetch(url, { method: 'POST', signal: combined, headers: { Authorization: 'Bearer ' + config.apiKey, 'Content-Type': 'application/json' }, body: JSON.stringify(responses ? { model: config.model, input: wire, max_output_tokens: config.maxOutputTokens, stream: false } : { model: config.model, messages: wire, [config.maxTokensField ?? 'max_tokens']: config.maxOutputTokens, stream: false }) }, transport);
  const rawId = response.headers.get('x-request-id') ?? response.headers.get('request-id');
  const providerId = rawId && /^[\w.:-]{1,160}$/.test(rawId) ? rawId : undefined;
  if (!response.ok) { await response.body?.cancel(); throw new Error('Model HTTP ' + response.status + (providerId ? '; requestId=' + providerId : '')); }
  if (!response.body) throw new Error('Empty model body');
  const reader = response.body.getReader(); let bytes = 0; const chunks: Uint8Array[] = [];
  try { for (;;) { const { value, done } = await reader.read(); if (done) break; bytes += value.length; if (bytes > 4_000_000) throw new Error('Model response too large'); chunks.push(value); } } catch (error) {
    combined.throwIfAborted();
    if (error instanceof Error && error.message === 'Model response too large') throw error;
    throw new ModelTransportError(networkCode(error), 'body', url.hostname, 1, providerId);
  } finally { await reader.cancel().catch(() => {}); }
  combined.throwIfAborted();
  const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  let text: string;
  if (responses) {
    if (data.status !== 'completed') throw new Error('Incomplete model response');
    text = (data.output ?? []).filter((o: any) => o.type === 'message').flatMap((o: any) => o.content ?? []).filter((c: any) => c.type === 'output_text').map((c: any) => c.text).join('');
  } else {
    if (data.choices?.[0]?.finish_reason !== 'stop') throw new Error('Incomplete model response');
    text = data.choices[0]?.message?.content;
  }
  if (typeof text !== 'string' || !text.trim()) throw new Error('Empty model output');
  const requestId = providerId;
  return { text, ...(requestId ? { requestId } : {}), ...(data.usage && typeof data.usage === 'object' && !Array.isArray(data.usage) ? { usage: data.usage } : {}) };
}
