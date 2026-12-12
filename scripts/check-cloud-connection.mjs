// Anonymous, read-only probe. Run from a user's network and from the server to
// distinguish public transport/asset failures from application availability.
const origin = new URL(process.argv[2] || 'https://www.dreamatic.art').origin;
let failed = false;
async function probe(path, expected, jsonCheck) {
  const started = performance.now();
  try {
    const response = await fetch(new URL(path, origin), {signal:AbortSignal.timeout(30000), redirect:'error'});
    const body = await response.text();
    const ok = response.status === expected && (!jsonCheck || jsonCheck(JSON.parse(body)));
    failed ||= !ok;
    console.log(JSON.stringify({time:new Date().toISOString(),path,status:response.status,ok,ms:Math.round(performance.now()-started),bytes:Buffer.byteLength(body),cache:response.headers.get('cache-control')}));
    return ok ? body : undefined;
  } catch (error) {
    failed = true;
    console.log(JSON.stringify({time:new Date().toISOString(),path,ok:false,ms:Math.round(performance.now()-started),error:error.message}));
  }
}
await probe('/api/health',200,data=>data.ok===true);
await probe('/api/cloud/mode',200,data=>data.cloud===true);
// An anonymous 401 is expected; it checks the identity dependency without a login.
await probe('/api/cloud/me',401,data=>data.code==='UNAUTHENTICATED');
const html = await probe('/art/',200);
const assets = [...(html || '').matchAll(/(?:src|href)="([^" ]+\.(?:js|css))"/g)].map(match=>match[1]);
if (!assets.length) failed = true;
for (const path of assets) {
  const url = new URL(path, origin);
  if (url.origin !== origin) { failed = true; continue; }
  await probe(url.pathname,200);
}
process.exitCode = failed ? 1 : 0;
