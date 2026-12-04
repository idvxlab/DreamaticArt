import { modelConfig } from './model-config.js';
import { requestModel, type ModelMessage, type ModelReply } from './model-client.js';
import { reportedTokens } from './media-usage.js';
import type { EditActivityReporter } from '../edit-activity.js';
/** One bounded model request, no tool runtime, filesystem access or implicit retries of domain actions. */
export async function requestEditDecision(options: {
  system: string; context: string; signal: AbortSignal; report?: EditActivityReporter | undefined;
  role?: 'editor' | 'builder'; timeoutMs?: number;
  model?: (messages: ModelMessage[], signal: AbortSignal) => Promise<ModelReply>;
}): Promise<string> {
  const role = options.role ?? 'editor';
  if (!options.system.trim() || !options.context.trim() || options.system.length + options.context.length > 100000) throw new Error('Editing context exceeds allowed bounds');
  const limit = options.timeoutMs ?? 60000;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 900000) throw new Error('Invalid editing deadline');
  const signal = AbortSignal.any([options.signal, AbortSignal.timeout(limit)]);
  signal.throwIfAborted();
  const config = options.model ? undefined : modelConfig(role);
  options.report?.({ actor: role, label: 'Model response', state: 'started' });
  let received = false;
  try {
    const messages: ModelMessage[] = [{ role: 'system', content: options.system }, { role: 'user', content: options.context }];
    const reply = await (options.model ?? ((messages, signal) => requestModel(config!, messages, signal)))(messages, signal);
    received = true;
    const tokens = reportedTokens(reply.usage);
    options.report?.({ actor: role, label: 'Model response', state: 'completed' }, tokens === null ? {} : { tokens });
    signal.throwIfAborted();
    return reply.text;
  } catch (error) {
    if (!received) options.report?.({ actor: role, label: 'Model response', state: 'failed' }, {});
    throw error;
  }
}
