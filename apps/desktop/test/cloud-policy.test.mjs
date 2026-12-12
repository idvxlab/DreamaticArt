import test from 'node:test';
import assert from 'node:assert/strict';
import { cloudOrigin, workbenchURL, previewURL, navigationURL, trustedIPC, restoreBounds, OFFICIAL_ORIGIN as origin } from '../cloud-policy.mjs';
import config from '../builder-cloud.cjs';
import { createCloudUpdates } from '../cloud-updates.mjs';
test('production origin is fixed; only development permits loopback HTTP', () => {
  assert.equal(cloudOrigin(), origin);
  assert.equal(cloudOrigin('http://127.0.0.1:9999', false), 'http://127.0.0.1:9999');
  for (const url of ['https://evil.test', 'https://www.dreamatic.art.evil.test', 'http://127.0.0.1', `${origin}/art/`, `${origin}/?key=secret`, 'https://x:y@www.dreamatic.art/']) assert.throws(() => cloudOrigin(url));
});
test('navigation, previews and native privilege have separate boundaries', () => {
  assert.equal(navigationURL(`${origin}/`, origin), true);
  assert.equal(workbenchURL(`${origin}/`, origin), false);
  assert.equal(workbenchURL(`${origin}/art/admin`, origin), true);
  assert.equal(workbenchURL(`${origin}/art/../assets/a.html`, origin), false);
  const url = `${origin}/cloud-preview/${'a'.repeat(48)}/artifacts/index.html`;
  assert.equal(previewURL(url, origin), true); assert.equal(workbenchURL(url, origin), false);
  assert.equal(previewURL('https://evil.test/cloud-preview/abc/a', origin), false);
});
test('IPC rejects subframes, other windows and unprivileged same-origin pages', () => {
  const frame = { url: `${origin}/art/` }; const contents = { mainFrame: frame }; const window = { webContents: contents };
  assert.equal(trustedIPC({ sender: contents, senderFrame: frame }, window, origin), true);
  assert.equal(trustedIPC({ sender: contents, senderFrame: { url: frame.url } }, window, origin), false);
  assert.equal(trustedIPC({ sender: {}, senderFrame: frame }, window, origin), false);
  frame.url = `${origin}/`; assert.equal(trustedIPC({ sender: contents, senderFrame: frame }, window, origin), false);
});
test('window recovery clamps oversized and partially offscreen bounds', () => {
  const displays = [{ workArea: { x:0,y:0,width:1200,height:800 } }];
  assert.deepEqual(restoreBounds({ x:-300,y:-200,width:1800,height:1200 }, displays), {x:0,y:0,width:1200,height:800});
  assert.deepEqual(restoreBounds({ x:9999,y:9999,width:900,height:600 }, displays), {width:1440,height:940});
  assert.deepEqual(restoreBounds({ x:NaN }, displays), {width:1440,height:940});
});
test('cloud package cannot include runtime or old updater and has no old production feed', () => {
  assert.equal(config.appId, 'design.dreamatic.cloud.desktop'); assert.equal(config.publish, null); assert.deepEqual(config.extraResources, []);
  for (const file of config.files) assert.doesNotMatch(file, /legacy|lifecycle|^updates|power-state/);
  assert.deepEqual(config.mac.target[0].arch, ['arm64','x64']); assert.equal(config.nsis.deleteAppDataOnUninstall, false);
});
test('unpublished update channel never downloads or installs', async () => {
  let message; const updates = createCloudUpdates({ app: {isPackaged:true,getVersion:()=> '2.4.1'}, dialog: {showMessageBox: async options => {message=options;}}, getWindow:()=>null });
  await updates.check(); assert.match(message.detail, /not published/);
});

test('server protocol negotiation accepts legacy servers and blocks incompatible or malformed ranges', async () => {
 const {compatibleDesktop}=await import('../cloud-policy.mjs');
 assert.equal(compatibleDesktop(undefined),true);assert.equal(compatibleDesktop({minProtocol:1,maxProtocol:1}),true);
 for(const range of [null,{}, {minProtocol:2,maxProtocol:3},{minProtocol:'1',maxProtocol:1},{minProtocol:1,maxProtocol:0}])assert.equal(compatibleDesktop(range),false);
});


test('private preview and PDF links stay in an authenticated unprivileged window', () => {
 for(const path of ['/assets/runs/project/artifacts/portfolio-123/portfolio.pdf','/assets/runs/project/final/00-index.html',`/api/runs/project/versions/${'a'.repeat(64)}/files/final/00-index.html`]){assert.equal(previewURL(origin+path,origin),true);assert.equal(workbenchURL(origin+path,origin),false);}
 for(const path of ['/api/config','/assets/runs/project/script.js','/api/runs/project/export'])assert.equal(previewURL(origin+path,origin),false);
});
