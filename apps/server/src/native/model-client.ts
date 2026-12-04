import { modelFetch, ModelTransportError, networkCode } from './model-transport.js';
/** Provider JSON transport only. Model content and handoffs use Markdown. */
export interface ModelConfig { protocol: 'openai-completions' | 'openai-responses'; baseUrl: string; apiKey: string; model: string; maxOutputTokens: number; timeoutMs: number }
export interface ModelReply { text: string; requestId?: string; usage?: Record<string, unknown> }
export async function requestModel(config: ModelConfig, messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>, signal: AbortSignal, transport: typeof fetch = fetch): Promise<ModelReply> {
  if (!config.model || !config.apiKey || !Number.isSafeInteger(config.maxOutputTokens) || config.maxOutputTokens < 1 || !Number.isSafeInteger(config.timeoutMs) || config.timeoutMs < 1) throw new Error('Invalid model configuration');
  if (!['openai-completions', 'openai-responses'].includes(config.protocol)) throw new Error('Unsupported protocol');
  if (!config.baseUrl?.trim()) throw new Error('Configure reasoning provider, model and API key in System Settings');
  const responses = config.protocol === 'openai-responses';
  const url = new URL(config.baseUrl.replace(/\/+$/, '') + (responses ? '/responses' : '/chat/completions'));
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('Invalid provider endpoint');
  const combined = AbortSignal.any([signal, AbortSignal.timeout(config.timeoutMs)]);
  const response = await modelFetch(url, { method: 'POST', signal: combined, headers: { Authorization: 'Bearer ' + config.apiKey, 'Content-Type': 'application/json' }, body: JSON.stringify(responses ? { model: config.model, input: messages.map(m => ({ role: m.role, content: m.content })), max_output_tokens: config.maxOutputTokens, stream: false } : { model: config.model, messages, max_tokens: config.maxOutputTokens, stream: false }) }, transport);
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
