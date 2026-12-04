import { modelCapabilities } from '@dreamatic/project-data';
import { CONFIG_FIELDS } from '../config-store.js';
import type { ModelConfig } from './model-client.js';
export function modelConfig(role: 'researcher' | 'designer' | 'editor' | 'builder' = 'researcher', env: NodeJS.ProcessEnv = process.env): ModelConfig {
  const setting = (key: string) => env[key]?.trim() || CONFIG_FIELDS.find(f => f.key === key)?.defaultValue || '';
  const model = setting('DREAMATIC_MODEL_' + role.toUpperCase()) || setting('DREAMATIC_MODEL');
  const baseUrl = setting('DREAMATIC_BASE_URL'), apiKey = setting('DREAMATIC_API_KEY');
  if (!model || !baseUrl || !apiKey) throw new Error('Configure reasoning provider, model and API key in System Settings');
  const capabilities = modelCapabilities(model, env.DREAMATIC_MODEL_CAPABILITIES ?? '');
  const contextWindow = capabilities.contextWindow || Number(setting('DREAMATIC_CONTEXT_WINDOW'));
  const maxOutputTokens = capabilities.maxTokens || Number(setting('DREAMATIC_MAX_TOKENS'));
  if (!Number.isSafeInteger(contextWindow) || contextWindow < 1 || !Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 1) throw new Error('Configure custom model context window and output limit in System Settings: native Harness requires DREAMATIC_CONTEXT_WINDOW and DREAMATIC_MAX_TOKENS, or explicit contextWindow/maxTokens for the selected model in DREAMATIC_MODEL_CAPABILITIES.');
  if (maxOutputTokens >= contextWindow) throw new Error('DREAMATIC_MAX_TOKENS must be smaller than DREAMATIC_CONTEXT_WINDOW to leave space for model input.');
  return { protocol: setting('DREAMATIC_PROVIDER_TYPE') === 'openai-responses' ? 'openai-responses' : 'openai-completions', baseUrl, apiKey, model, maxOutputTokens, ...(capabilities.compat?.maxTokensField ? { maxTokensField: capabilities.compat.maxTokensField } : {}), timeoutMs: Number(setting('DREAMATIC_MODEL_TOTAL_TIMEOUT_MS')) || 180000 };
}

