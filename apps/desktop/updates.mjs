import { spawnSync } from 'node:child_process';
import { access } from 'node:fs/promises';
import { constants } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
export async function createDesktopUpdates({ app, runtime, service, beforeInstall }) {
  const { UpdateController } = await import(pathToFileURL(join(runtime, 'apps/server/dist/update/controller.mjs')).href);
  const { OFFICIAL, downloadHost } = await import(pathToFileURL(join(runtime, 'apps/server/dist/update/protocol.mjs')).href);
  const { default: updaterModule } = await import('electron-updater');
  const updater = updaterModule.autoUpdater;
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.allowDowngrade = false; updater.allowPrerelease = false;
  updater.disableDifferentialDownload = true;
  updater.on('error', () => {}); // errors are reported by the controller's awaited operations
  updater.netSession.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !downloadHost(details.url) }));
  let reason = !app.isPackaged ? 'Development desktop builds cannot install updates' : null;
  if (process.platform === 'darwin') {
    const signature = spawnSync('/usr/bin/codesign', ['-dv', '--verbose=4', app.getPath('exe')], { encoding: 'utf8' });
    if (signature.status !== 0 || !/TeamIdentifier=[A-Z0-9]{10}/.test(signature.stderr || '')) reason = 'A Developer ID signed application is required for automatic updates';
    if (app.getPath('exe').startsWith('/Volumes/')) reason = 'Move DreamaticArt to Applications before updating';
    try { await access(join(app.getAppPath(), '..'), constants.W_OK); } catch { reason = 'Installation directory is not writable'; }
  }
  if (process.platform === 'win32' && process.env.PORTABLE_EXECUTABLE_DIR) reason = 'Portable ZIP installation; use the official NSIS installer';
  const gate = action => new Promise((resolve, reject) => {
    const id = randomUUID();
    const timer = setTimeout(() => done(new Error('Local service did not acknowledge update gate')), 5000);
    function done(error, result) { clearTimeout(timer); service.child.off('message', message); error ? reject(error) : resolve(result); }
    function message(m) { if (m?.type === 'dreamatic-update-gate-result' && m.id === id) done(null, m.result); }
    service.child.on('message', message); service.child.send({ type: 'dreamatic-update-gate', id, action });
  });
  const adapter = {
    reason,
    async prepare(m, asset, signal, progress) {
      await prepareDesktopUpdate(updater, m, asset, signal, progress, OFFICIAL);
    },
    drain: () => gate('drain'),
    resume: () => gate('resume'),
    async install() { await beforeInstall(); updater.quitAndInstall(false, true); },
  };
  const manager = new UpdateController({ path: join(app.getPath('userData'), 'update-state.json'), current: { version: app.getVersion(), mode: 'desktop', revision: null, dirty: false }, platform: process.platform, arch: process.arch, adapter });
  let draining = null;
  const snapshot = manager.snapshot.bind(manager);
  manager.snapshot = () => ({ ...snapshot(), draining });
  const gateState = message => { if (message?.type === 'dreamatic-update-gate-state') draining = message.draining; };
  service.child.on('message', gateState);
  manager.client = client => {
    if (!client || !/^[a-f0-9-]{36}$/.test(client.id) || client.ack !== null && typeof client.ack !== 'string') throw new Error('Invalid desktop update client');
    service.child.send({ type: 'dreamatic-update-client', client: { id: client.id, ack: client.ack } });
  };
  await manager.initialize(); manager.start();
  updater.on('error', error => {
    if (manager.state.phase !== 'installing') return;
    manager.state.phase = 'error'; manager.state.error = error.message;
    void manager.save().finally(() => { app.relaunch(); app.exit(1); });
  });
  const timer = setInterval(() => { if (manager.state.phase === 'ready' && !manager.operation) void manager.command('restart'); }, 3000); timer.unref();
  app.once('will-quit', () => { clearInterval(timer); service.child.off('message', gateState); manager.dispose(); });
  return manager;
}

export async function prepareDesktopUpdate(updater, m, asset, signal, progress, official) {
  updater.setFeedURL({ provider: 'generic', url: `${official}/api/releases/update/${encodeURIComponent(m.tag)}/${asset.platform}/${asset.arch}/`, useMultipleRangeRequest: false });
  const result = await updater.checkForUpdates();
  const info = result?.updateInfo;
  if (info?.version !== m.version || info.files?.length !== 1 || info.files[0].url !== asset.url || info.files[0].sha512 !== asset.sha512 || info.files[0].size !== asset.size) throw new Error('Updater feed differs from approved release');
  if (signal.aborted) throw new Error('Update cancelled');
  const token = result.cancellationToken;
  const abort = () => token.cancel(); signal.addEventListener('abort', abort, { once: true });
  const report = p => progress({ received: p.transferred, total: p.total });
  updater.on('download-progress', report);
  try { await updater.downloadUpdate(token); } finally { signal.removeEventListener('abort', abort); updater.off('download-progress', report); }
}
