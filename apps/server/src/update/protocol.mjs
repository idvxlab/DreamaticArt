export const OFFICIAL = 'https://www.dreamatic.art';
export const REPOSITORY = 'https://github.com/idvxlab/DreamaticArt';
export const INTERVAL = 6 * 60 * 60 * 1000;
export function stableVersion(tag) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-release(?:-tag)?)?$/.exec(tag ?? '');
  if (!m || m.slice(1).some(x => !Number.isSafeInteger(Number(x)))) throw new Error('Invalid stable version');
  return m.slice(1).map(Number).join('.');
}
export function compareVersions(a, b) {
  const x = stableVersion(a).split('.').map(Number), y = stableVersion(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return Math.sign(x[i] - y[i]);
  return 0;
}
export function trustedURL(value, asset = false) {
  const u = new URL(value);
  if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash) throw new Error('Untrusted update URL');
  if (asset ? !(u.origin === 'https://github.com' && u.pathname.startsWith('/idvxlab/DreamaticArt/releases/download/')) : u.origin !== OFFICIAL) throw new Error('Untrusted update URL');
  return u;
}
export function validateManifest(m) {
  if (!m || m.schemaVersion !== 1 || stableVersion(m.tag) !== m.version || !/^[a-f0-9]{40}$/.test(m.revision) || !Array.isArray(m.assets)) throw new Error('Invalid update manifest');
  if (m.compatibility?.dataSchema !== 1 || m.compatibility?.migrations !== false) throw new Error('Unsupported update compatibility');
  if (m.releaseUrl !== `${REPOSITORY}/releases/tag/${encodeURIComponent(m.tag)}` || !Number.isFinite(Date.parse(m.publishedAt)) || typeof m.notes !== 'string' || m.notes.length > 100000) throw new Error('Invalid release details');
  const seen = new Set();
  for (const a of m.assets) {
    if (!['mac-zip', 'nsis'].includes(a.kind) || !['darwin', 'win32'].includes(a.platform) || !['arm64', 'x64'].includes(a.arch) || !/^[\w.-]+$/.test(a.name) || !Number.isSafeInteger(a.size) || a.size <= 0 || !/^[A-Za-z0-9+/]{86}==$/.test(a.sha512)) throw new Error('Invalid update asset');
    if (a.kind === 'mac-zip' && (a.platform !== 'darwin' || !a.name.endsWith('.zip')) || a.kind === 'nsis' && (a.platform !== 'win32' || !a.name.endsWith('.exe'))) throw new Error('Inconsistent update asset');
    const key = `${a.platform}/${a.arch}`;
    if (seen.has(key)) throw new Error('Duplicate update asset'); seen.add(key);
    trustedURL(a.url, true);
    if (a.url !== `${REPOSITORY}/releases/download/${encodeURIComponent(m.tag)}/${a.name}`) throw new Error('Asset is outside release');
  }
  return m;
}
export function selectAsset(m, platform, arch) { return m.assets.find(a => a.platform === platform && a.arch === arch); }
export async function readMetadata(response, limit = 262144) {
  if (!response.body) throw new Error('Empty update metadata');
  const reader = response.body.getReader(); let size = 0; const chunks = [];
  try {
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength; if (size > limit) throw new Error('Update metadata too large'); chunks.push(value);
    }
  } catch (e) { await reader.cancel().catch(() => {}); throw e; }
  finally { reader.releaseLock(); }
  const joined = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.length; }
  return JSON.parse(new TextDecoder().decode(joined));
}
export async function fetchManifest(fetcher = fetch) {
  const r = await fetcher(`${OFFICIAL}/api/releases/latest`, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`Version service unavailable (${r.status})`);
  const data = await readMetadata(r);
  if (data.stale) throw new Error('Version service cache is stale');
  return validateManifest(data.update);
}
export function downloadHost(url) {
  const u = new URL(url);
  return u.protocol === 'https:' && !u.username && !u.password && !u.port && (u.origin === OFFICIAL || u.hostname === 'github.com' && u.pathname.startsWith('/idvxlab/DreamaticArt/releases/download/') || ['release-assets.githubusercontent.com', 'objects.githubusercontent.com'].includes(u.hostname));
}
