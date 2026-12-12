import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
export const CLOUD_FEED = 'https://www.dreamatic.art/api/releases/cloud-desktop/';
export function validCloudFeed(value) { return value === CLOUD_FEED; }
// Independent release configuration, shipped in the signed package. No runtime/env feed override.
export function createCloudUpdates({ app, dialog, getWindow }) {
  let busy = false;
  const show = options => { const window = getWindow(); return window ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options); };
  return {
    async check() {
      if (busy) return;
      busy = true;
      try {
        const release = JSON.parse(await readFile(new URL('./cloud-release.json', import.meta.url), 'utf8'));
        let reason = !app.isPackaged ? 'Development build / 开发版本' : !release.enabled ? 'Cloud desktop updates are not published yet. / 云端桌面版更新尚未发布。' : !validCloudFeed(release.feed) ? 'Invalid update source / 更新源无效' : null;
        if (!reason && process.platform === 'darwin') {
          const signature = spawnSync('/usr/bin/codesign', ['-dv', '--verbose=4', app.getPath('exe')], {encoding:'utf8'});
          if (signature.status !== 0 || !/TeamIdentifier=[A-Z0-9]{10}/.test(signature.stderr || '')) reason = 'A signed application is required. / 需要正式签名的应用。';
          if (app.getPath('exe').startsWith('/Volumes/')) reason = 'Move the application to Applications. / 请先将应用移至应用程序目录。';
        }
        if (reason) return await show({ type:'info', title:'DreamaticArt Cloud', message:`DreamaticArt Cloud ${app.getVersion()}`, detail:`${reason}\nThis build cannot install local-edition updates. / 此版本不会安装旧本地版更新。`, buttons:['OK'] });
        const { default: module } = await import('electron-updater');
        const updater = module.autoUpdater;
        updater.autoDownload = false; updater.autoInstallOnAppQuit = false;
        updater.allowDowngrade = false; updater.allowPrerelease = false;
        updater.netSession.webRequest.onBeforeRequest((details, callback) => {
          // Dedicated official endpoint only; redirects to other channels/hosts are rejected.
          callback({ cancel: !details.url.startsWith(CLOUD_FEED) });
        });
        updater.setFeedURL({provider:'generic', url:release.feed});
        // Listener avoids unhandled error events; failure is reported by awaited calls below.
        const onError = () => {}; updater.on('error', onError);
        try {
          const result = await updater.checkForUpdates();
          if (!result || result.updateInfo.version === app.getVersion()) return await show({message:'No updates / 暂无更新',buttons:['OK']});
          const info = result.updateInfo;
          if (!info.files?.length || info.files.some(file => !file.sha512 || !Number.isFinite(file.size) || !new URL(file.url, CLOUD_FEED).href.startsWith(CLOUD_FEED))) throw new Error('Untrusted update metadata');
          if ((await show({message:`Download ${info.version}? / 下载新版本？`,detail:'Cloud tasks continue during updates. / 更新期间云端任务继续运行。',buttons:['Cancel / 取消','Download / 下载'],defaultId:0,cancelId:0})).response !== 1) return;
          await updater.downloadUpdate();
          if ((await show({message:'Restart to install? / 重启安装？',detail:'Finish uploads and save drafts before continuing. / 请先完成上传并保存草稿。',buttons:['Later / 稍后','Restart / 重启'],defaultId:0,cancelId:0})).response === 1) updater.quitAndInstall(false,true);
        } finally { updater.removeListener('error', onError); }
      } catch { await show({type:'error',message:'Update unavailable / 更新不可用',detail:'Your current version remains installed. Retry later. / 当前版本保留，请稍后重试。',buttons:['OK']}); }
      finally { busy = false; }
    },
  };
}
