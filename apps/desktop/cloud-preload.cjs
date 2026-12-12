const { contextBridge, ipcRenderer } = require('electron');
// No bridge in subframes; authorization is repeated by the main process.
if (process.isMainFrame && /^\/art\/(?:admin)?$/.test(location.pathname)) {
  let reported = false;
  const observer = new MutationObserver(() => checkReady());
  function checkReady() {
    const content = document.querySelector('#root .studio-signin, #root .cloud-shell');
    if (!reported && content && content.getBoundingClientRect().height > 0 && (content.matches('.cloud-shell') || content.querySelector('input[type=password]:not([disabled]), [role=alert]'))) {
      reported = true; observer.disconnect(); ipcRenderer.send('cloud-interface-ready');
    }
  }
  window.addEventListener('DOMContentLoaded', () => { observer.observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled']});checkReady(); }, {once:true});
  contextBridge.exposeInMainWorld('dreamaticCloudDesktop', {
    protocol: 1,
    platform: process.platform,
    copyPublicationLink: value => ipcRenderer.invoke('cloud-copy-publication', value),
    onCommand: callback => { const listener = (_event, action) => { if (['new-project', 'search'].includes(action)) callback(action); }; ipcRenderer.on('cloud-command', listener); return () => ipcRenderer.removeListener('cloud-command', listener); },
    clearSession: () => ipcRenderer.invoke('cloud-clear-session'),
    retry: () => ipcRenderer.invoke('cloud-retry'),
    updates: () => ipcRenderer.invoke('cloud-updates'),
    onResume: callback => { const listener = () => callback(); ipcRenderer.on('cloud-resume', listener); return () => ipcRenderer.removeListener('cloud-resume', listener); },
  });
}

const startupURL = process.argv.find(value => value.startsWith('--dreamatic-startup='))?.slice('--dreamatic-startup='.length);
if (process.isMainFrame && startupURL && location.protocol === 'file:' && new URL(location.href).pathname === new URL(startupURL).pathname) {
  contextBridge.exposeInMainWorld('dreamaticStartup', {
    retry: language => ipcRenderer.invoke('startup-retry', language),
    website: () => ipcRenderer.invoke('startup-website'),
    updates: () => ipcRenderer.invoke('startup-updates'),
  });
}
