/** Safe, bounded provider diagnostics shared by generation, editing and revisions. */
export interface ImageFailure {
  message: string;
  code: string;
  retryable: boolean;
  status?: number;
  phase: 'generation' | 'download';
  retryAfterMs?: number | undefined;
  timeoutMs?: number;
  elapsedMs?: number;
  providerMessage?: string;
  providerCode?: string;
  requestId?: string;
  action?: string;
}
export function safeImageDiagnostic(value: string, secrets: string[]): string {
  let text = value;
  for (const secret of secrets) if (secret) text = text.split(secret).join('[redacted]');
  return text.replace(/data:[^\s;,]+;base64,[A-Za-z0-9+/=]+/gi, '[media omitted]')
    .replace(/https?:\/\/[^\s<>"']+/gi, '[URL omitted]')
    .replace(/\bBearer\s+[^\s,;"']+/gi, 'Bearer [redacted]')
    .replace(/\b(?:sk-|sess-)[a-zA-Z0-9_-]+/g, '[redacted]')
    .replace(/((?:api[_ -]?key|access[_ -]?token|token|authorization|password|secret)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, '$1[redacted]')
    .replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 1200);
}
export function imageFailureAction(status: number, code: string, phase: ImageFailure['phase']): string {
  if (/^(insufficient_user_quota|insufficient_quota|quota_exceeded|insufficient_balance|billing_hard_limit_reached)$/i.test(code)) return 'Check the image service account balance and quota. Add sufficient credit or use a funded API key before retrying.';
  if (phase === 'download') return 'The generated image could not be downloaded. Check whether the result link expired or the storage service denied access, then retry.';
  if (/content_policy|safety|moderation|content_filter/i.test(code)) return 'Review the image prompt against the provider content policy and revise the affected request before retrying.';
  if (status === 401) return 'Check the image API key in Settings and replace it if invalid or expired.';
  if (status === 403) return 'The image service rejected this request. Check the provider message and account permissions or limits; contact the provider with the request ID if needed.';
  if (status === 404) return 'Check the image generation endpoint and model ID in Settings.';
  if (status === 400 || status === 422) return 'Check the image model, size and request parameters against the provider requirements.';
  if (status === 429) return 'The image service is rate limited. Wait for the provider limit to reset before continuing.';
  if (status === 408 || status >= 500) return 'The image service is temporarily unavailable. Retry later; contact the provider with the request ID if the problem persists.';
  return 'Check the provider error details and image service settings before continuing.';
}
const object = (value: unknown): Record<string,unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string,unknown> : {};
export function providerImageFailure(status: number, phase: ImageFailure['phase'], payload: unknown, headerRequestId: string | null, secrets: string[]): Omit<ImageFailure,'retryAfterMs'> {
  const root=object(payload), error=object(root.error);
  const rawMessage=typeof error.message === 'string' ? error.message : typeof root.message === 'string' ? root.message : typeof root.detail === 'string' ? root.detail : undefined;
  let providerMessage=rawMessage ? safeImageDiagnostic(rawMessage,secrets) : '';
  const rawCode=typeof error.code === 'string' ? error.code : typeof root.code === 'string' ? root.code : '';
  const providerCode=/^[a-zA-Z0-9_.:-]{1,100}$/.test(rawCode) && safeImageDiagnostic(rawCode,secrets) === rawCode ? rawCode : '';
  const messageId=rawMessage?.match(/\brequest[_ -]?id\s*[:=]\s*([a-zA-Z0-9_.:-]{1,160})/i)?.[1];
  const rawId=error.request_id ?? root.request_id ?? headerRequestId ?? messageId;
  const requestId=typeof rawId === 'string' && /^[a-zA-Z0-9_.:-]{1,160}$/.test(rawId) && safeImageDiagnostic(rawId,secrets) === rawId ? rawId : '';
  if(requestId) providerMessage=providerMessage.replace(/\s*\(request[_ -]?id\s*[:=]\s*[a-zA-Z0-9_.:-]+\)\s*/ig,' ').trim();
  const quota=/^(insufficient_user_quota|insufficient_quota|quota_exceeded|insufficient_balance|billing_hard_limit_reached)$/i.test(providerCode);
  const action=imageFailureAction(status,providerCode,phase);
  const details=[`Image ${phase} failed (HTTP ${status}${providerCode ? '; '+providerCode : ''})`,providerMessage,action,requestId ? `Request ID: ${requestId}` : ''].filter(Boolean);
  return {message:details.join('\n'),code:`HTTP_${status}`,status,phase,retryable:!quota && (status===408||status===429||status>=500),action,
    ...(providerMessage ? {providerMessage} : {}),...(providerCode ? {providerCode} : {}),...(requestId ? {requestId} : {})};
}
export function imageBatchFailureMessage(saved: number,total: number, failures: Array<{label:string;attempts:number;error:ImageFailure}>) {
  const reasons=failures.map(({label,attempts,error})=>`- ${label} (${error.code}${error.providerCode ? '; '+error.providerCode : ''}, ${attempts} attempt(s))\n  ${error.providerMessage || error.message}${error.requestId ? '\n  Request ID: '+error.requestId : ''}`);
  const actions=[...new Set(failures.flatMap(({error})=>error.action ? [error.action] : []))];
  return `Image generation paused: ${saved}/${total} images saved.\nNeeds retry:\n${reasons.join('\n')}\n\n${actions.join('\n')}\nSuccessful images are retained. Continue workflow retries only missing images after the cause is resolved.`;
}
