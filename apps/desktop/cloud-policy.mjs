export const OFFICIAL_ORIGIN = 'https://www.dreamatic.art';
export const PARTITION = 'persist:dreamatic-cloud-v1';
export function cloudOrigin(value = OFFICIAL_ORIGIN, packaged = true) {
  const url = new URL(value);
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('Expected a cloud origin');
  if (url.origin !== OFFICIAL_ORIGIN && (packaged || url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname))) throw new Error('Untrusted cloud origin');
  return url.origin;
}
export function sameOrigin(value, origin) {
  try { const url = new URL(value); return url.origin === origin && !url.username && !url.password; } catch { return false; }
}
export function workbenchURL(value, origin) {
  if (!sameOrigin(value, origin)) return false;
  return /^\/art\/(?:admin)?$/.test(new URL(value).pathname);
}
export function navigationURL(value, origin) {
  if (!sameOrigin(value, origin)) return false;
  const path = new URL(value).pathname;
  return path === '/' || /^\/art\/(?:admin)?$/.test(path);
}
export function previewURL(value, origin) {
  if (!sameOrigin(value, origin)) return false;
  const path = new URL(value).pathname;
  return /^\/cloud-preview\/[a-f0-9]+\//.test(path)
    || /^\/assets\/runs\/[a-zA-Z0-9._-]+\/.+\.(?:html?|pdf)$/.test(path)
    || /^\/api\/runs\/[a-zA-Z0-9._-]+\/versions\/[a-f0-9]{64}\/files\/.+\.(?:html?|pdf)$/.test(path);
}
export function externalURL(value) {
  try { const u = new URL(value); return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password; } catch { return false; }
}
export function trustedIPC(event, window, origin) {
  return !!window && event.sender === window.webContents && event.senderFrame === window.webContents.mainFrame && workbenchURL(event.senderFrame.url, origin);
}
export function restoreBounds(saved, displays) {
  const fallback = { width: 1440, height: 940 };
  if (!saved || !['x','y','width','height'].every(k => Number.isFinite(saved[k]))) return fallback;
  const area = displays.find(({ workArea: a }) => saved.x < a.x + a.width && saved.x + saved.width > a.x && saved.y < a.y + a.height && saved.y + saved.height > a.y)?.workArea;
  if (!area) return fallback;
  const width = Math.min(Math.max(900, saved.width), area.width), height = Math.min(Math.max(600, saved.height), area.height);
  return { width, height, x: Math.max(area.x, Math.min(saved.x, area.x + area.width - width)), y: Math.max(area.y, Math.min(saved.y, area.y + area.height - height)) };
}
export function compatibleDesktop(range, protocol = 1) {
  if (range === undefined) return true; // Existing cloud release predates negotiation.
  return !!range && Number.isSafeInteger(range.minProtocol) && Number.isSafeInteger(range.maxProtocol) && range.minProtocol <= protocol && range.maxProtocol >= protocol;
}
