import { app, BrowserWindow, Menu, dialog, shell, session, ipcMain, screen, powerMonitor, clipboard, WebContentsView } from 'electron';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { cloudOrigin, PARTITION, sameOrigin, workbenchURL, navigationURL, previewURL, externalURL, trustedIPC, restoreBounds, compatibleDesktop } from './cloud-policy.mjs';
import { createCloudUpdates } from './cloud-updates.mjs';
app.setName('DreamaticArt Cloud');
app.setPath('userData', process.env.DREAMATIC_DESKTOP_TEST_DATA || join(app.getPath('appData'), 'DreamaticCloudDesktop'));
const origin = cloudOrigin(process.env.DREAMATIC_CLOUD_ORIGIN, app.isPackaged);
const entry = `${origin}/art/`;
let mainWindow, cloudSession, connecting = false, updates;
const previews = new Set();
const connectionFile = fileURLToPath(new URL('./connection.html', import.meta.url));
const stateFile = join(app.getPath('userData'), 'window.json');
let startupLanguage, connectionEpoch = 0, pageReady;
function removeLoadingCover(window) {
  if (!window.startupView) return;
  if (!window.isDestroyed()) window.contentView.removeChildView(window.startupView);
  if (!window.startupView.webContents.isDestroyed()) window.startupView.webContents.close(); window.startupView = undefined;
}
async function coverLoading(window) {
  const view = new WebContentsView({webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,preload:fileURLToPath(new URL('./cloud-preload.cjs',import.meta.url)),additionalArguments:[`--dreamatic-startup=${pathToFileURL(connectionFile).href}`]}});
  window.startupView = view; window.contentView.addChildView(view);
  const resize=()=>{const {width,height}=window.getContentBounds();view.setBounds({x:0,y:0,width,height});};resize();
  window.on('resize',resize);view.webContents.once('destroyed',()=>window.removeListener('resize',resize));
  view.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  view.webContents.on('will-navigate',event=>event.preventDefault());
  await view.webContents.loadFile(connectionFile,{hash:'loading',query:{lang:startupLanguage || app.getLocale(),state:'loading'}});
}
async function showConnection(state = 'loading') { const window = mainWindow; if (!window || window.isDestroyed()) return; try { await window.loadFile(connectionFile, { hash: state, query: { lang: startupLanguage || app.getLocale(), state } }); } finally { removeLoadingCover(window); } }
async function connect(language) {
  if (connecting || !mainWindow) return;
  connecting = true;
  if (['zh', 'en'].includes(language)) startupLanguage = language;
  const window = mainWindow, ticket = ++connectionEpoch;
  try {
    await showConnection('loading');
    // Fail closed: never load a local/no-auth workbench as a cloud client.
    const response = await cloudSession.fetch(`${origin}/api/cloud/mode`, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('Cloud unavailable');
    const mode = await response.json();
    if (window.isDestroyed() || mainWindow !== window || ticket !== connectionEpoch) return;
    if (mode.cloud !== true) throw new Error('Cloud unavailable');
    if (!compatibleDesktop(mode.desktop)) { await showConnection('upgrade'); return; }
    await coverLoading(window);
    const timeout = !app.isPackaged && process.env.DREAMATIC_DESKTOP_READY_TIMEOUT ? Math.max(500,Number(process.env.DREAMATIC_DESKTOP_READY_TIMEOUT)||45000) : 45000;
    let timer;
    const ready = new Promise((resolve,reject)=>{pageReady={window,resolve,reject};timer=setTimeout(()=>reject(new Error('Cloud interface did not render')),timeout);});
    try {
      // Keep the local branded view on top until React actually renders a login or workbench.
      void window.loadURL(entry).catch(error=>{ if(pageReady?.window===window)pageReady.reject(error); });
      await ready;
      removeLoadingCover(window);
    } finally { clearTimeout(timer); if(pageReady?.window===window)pageReady=undefined; }
  } catch { if (!window.isDestroyed() && mainWindow === window) await showConnection('error').catch(()=>{}); }
  finally { if (ticket === connectionEpoch) connecting = false; }
}
function openExternal(url) { if (externalURL(url)) void shell.openExternal(url); }
function guard(window, preview = false) {
  const allowed = url => preview ? previewURL(url, origin) : navigationURL(url, origin);
  const navigate = (event, url) => { if (!allowed(url)) { event.preventDefault(); openExternal(url); } };
  window.webContents.on('will-navigate', navigate);
  window.webContents.on('will-redirect', navigate);
  window.webContents.on('will-attach-webview', event => event.preventDefault());
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (previewURL(url, origin)) {
      const child = new BrowserWindow({ title: 'DreamaticArt Preview', width: 1280, height: 850, webPreferences: { session: cloudSession, nodeIntegration: false, contextIsolation: true, sandbox: true } });
      previews.add(child); child.on('closed', () => previews.delete(child)); guard(child, true); void child.loadURL(url).catch(() => child.close());
    } else openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-prevent-unload', event => {
    if (dialog.showMessageBoxSync(window, { type: 'question', buttons: ['Stay / 留在此页', 'Leave / 离开'], defaultId: 0, cancelId: 0, message: 'Discard unsaved changes? / 放弃未保存的更改？' }) === 1) event.preventDefault();
  });
}
async function createWindow() {
  let saved;
  try { saved = JSON.parse(await readFile(stateFile, 'utf8')); } catch {}
  mainWindow = new BrowserWindow({ title: 'DreamaticArt Cloud', ...restoreBounds(saved?.bounds, screen.getAllDisplays()), minWidth: 900, minHeight: 600, backgroundColor: '#ffffff', show: false,
    webPreferences: { additionalArguments: [`--dreamatic-startup=${pathToFileURL(connectionFile).href}`], session: cloudSession, preload: fileURLToPath(new URL('./cloud-preload.cjs', import.meta.url)), nodeIntegration: false, contextIsolation: true, sandbox: true } });
  guard(mainWindow);
  if (saved?.maximized) mainWindow.maximize();
  mainWindow.on('close', () => { void writeFile(stateFile, JSON.stringify({ bounds: mainWindow.getNormalBounds(), maximized: mainWindow.isMaximized() }), { mode: 0o600 }).catch(() => {}); });
  mainWindow.on('closed', () => { pageReady?.reject(new Error('Window closed')); removeLoadingCover(mainWindow); connectionEpoch++; connecting = false; mainWindow = null; for (const window of previews) window.close(); });
  mainWindow.webContents.on('render-process-gone', () => { if (pageReady) pageReady.reject(new Error('Renderer stopped')); else if(mainWindow)void showConnection('error').catch(()=>{}); });
  mainWindow.webContents.on('did-fail-load', (_event, code, _description, url, isMainFrame) => {
    if (isMainFrame && code !== -3 && !connecting && sameOrigin(url, origin) && mainWindow) void showConnection('error');
  });
  mainWindow.once('ready-to-show', () => mainWindow?.show()); void connect();
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.show(); mainWindow.focus(); } });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('activate', () => { if (mainWindow) mainWindow.show(); else if (cloudSession) void createWindow(); });
  void app.whenReady().then(async () => {
    await mkdir(app.getPath('userData'), { recursive: true });
    cloudSession = session.fromPartition(PARTITION);
    cloudSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    cloudSession.setPermissionCheckHandler(() => false);
    cloudSession.on('will-download', (event, item, contents) => {
      const source = contents?.getURL();
      if ((!workbenchURL(source, origin) && !previewURL(source, origin)) || !item.getURLChain().every(url => sameOrigin(url, origin) || url.startsWith(`blob:${origin}/`))) { event.preventDefault(); return; }
      const safeName = basename(item.getFilename().replaceAll('\\', '/')).replace(/[<>:"|?*\x00-\x1f]/g, '_');
      const path = dialog.showSaveDialogSync(BrowserWindow.fromWebContents(contents) || mainWindow, { defaultPath: join(app.getPath('downloads'), safeName || 'export.zip') });
      if (path) item.setSavePath(path); else item.cancel();
      item.once('done', (_e, state) => { if (state === 'completed') void dialog.showMessageBox({ message: 'Download saved / 下载已保存', buttons: ['OK', 'Show in folder / 在文件夹中显示'] }).then(result => { if (result.response === 1) shell.showItemInFolder(path); }); });
    });
    const startupCheck = event => {
      if (!mainWindow || ![mainWindow.webContents, mainWindow.startupView?.webContents].includes(event.sender) || event.senderFrame !== event.sender.mainFrame) throw new Error('Untrusted startup request');
      const url = new URL(event.senderFrame.url); url.hash = ''; url.search = '';
      if (url.href !== pathToFileURL(connectionFile).href) throw new Error('Untrusted startup page');
    };
    ipcMain.handle('startup-retry', (event, language) => { startupCheck(event); void connect(language); });
    ipcMain.handle('startup-website', event => { startupCheck(event); openExternal(origin); });
    ipcMain.handle('startup-updates', event => { startupCheck(event); void updates.check(); });
    const check = event => { if (!trustedIPC(event, mainWindow, origin)) throw new Error('Untrusted desktop request'); };
    ipcMain.on('cloud-interface-ready', event => { if (trustedIPC(event, mainWindow, origin) && pageReady?.window===mainWindow) pageReady.resolve(); });
    ipcMain.handle('cloud-clear-session', async event => {
      check(event);
      for (const window of previews) window.destroy();
      await cloudSession.closeAllConnections();
      await cloudSession.clearStorageData(); await cloudSession.clearCache();
    });
    ipcMain.handle('cloud-copy-publication', (event, value) => { check(event); if (typeof value !== 'string' || value.length > 4096 || !sameOrigin(value, origin) || !externalURL(value)) throw new Error('Invalid publication link'); clipboard.writeText(new URL(value).href); });
    ipcMain.handle('cloud-retry', event => { check(event); void connect(); });
    ipcMain.handle('cloud-updates', event => { check(event); void updates.check(); });
    updates = createCloudUpdates({ app, dialog, getWindow: () => mainWindow });
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: 'DreamaticArt', submenu: [{ role: 'about' }, { label: 'Reconnect / 重新连接', accelerator: 'CmdOrCtrl+Shift+R', click: () => void connect() }, { label: 'Check for updates / 检查更新', click: () => void updates.check() }, { label: 'Website / 官网', click: () => openExternal(origin) }, { type: 'separator' }, { role: 'quit' }] },
      { label: 'Project / 项目', submenu: [{ label: 'New project / 新建项目', accelerator: 'CmdOrCtrl+N', click: () => { if (mainWindow && workbenchURL(mainWindow.webContents.getURL(), origin)) mainWindow.webContents.send('cloud-command', 'new-project'); } }, { label: 'Search projects / 搜索项目', accelerator: 'CmdOrCtrl+K', click: () => { if (mainWindow && workbenchURL(mainWindow.webContents.getURL(), origin)) mainWindow.webContents.send('cloud-command', 'search'); } }] },
      { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' },
    ]));
    powerMonitor.on('resume', () => { if (mainWindow && workbenchURL(mainWindow.webContents.getURL(), origin)) mainWindow.webContents.send('cloud-resume'); });
    await createWindow();
  }).catch(error => { console.error('Desktop initialization failed:', error.name); dialog.showErrorBox('DreamaticArt', 'Unable to start. / 无法启动应用。'); app.quit(); });
}
