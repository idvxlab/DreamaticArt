import { cloudMessage } from './cloud-client';

export async function cloudRequest<T>(path: string, input?: unknown, options: { method?: string; signal?: AbortSignal } = {}): Promise<T> {
  const response = await fetch(path, {
    credentials: 'same-origin',
    cache: 'no-store',
    method: options.method ?? (input === undefined ? 'GET' : 'POST'),
    ...(input === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }),
    ...(options.signal ? { signal: options.signal } : {}),
  });
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new Event('cloud-session-expired'));
    throw Object.assign(new Error(cloudMessage(data.code ?? 'REQUEST_FAILED')), { status: response.status });
  }
  return data as T;
}
