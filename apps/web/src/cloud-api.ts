import { cloudMessage, assertCloudConnection } from './cloud-client';

export async function cloudRequest<T>(path: string, input?: unknown, options: { method?: string; signal?: AbortSignal; headers?: Record<string,string> } = {}): Promise<T> {
  const method = options.method ?? (input === undefined ? 'GET' : 'POST');
  if (!['GET', 'HEAD'].includes(method.toUpperCase()) && !path.startsWith('/api/auth/')) assertCloudConnection();
  const response = await fetch(path, {
    credentials: 'same-origin',
    cache: 'no-store',
    method: options.method ?? (input === undefined ? 'GET' : 'POST'),
    headers:{...(input===undefined?{}:{'Content-Type':'application/json'}),...options.headers},
    ...(input===undefined?{}:{body:JSON.stringify(input)}),
    signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
  });
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 403 && (path.startsWith('/api/admin/') || path === '/api/config' || path === '/api/performance')) window.dispatchEvent(new Event('cloud-permissions-changed'));
    // Identity refresh handles its own 401; emitting expiry here would invalidate
    // its request epoch before it can clear the initial loading state.
    if (response.status === 401 && path !== '/api/cloud/me') window.dispatchEvent(new Event('cloud-session-expired'));
    throw Object.assign(new Error(cloudMessage(data.code ?? 'REQUEST_FAILED')), { status: response.status, code: data.code });
  }
  return data as T;
}
