'use strict';

/**
 * Secure preload bridge: exposes only the desktop API under window.prsDesktop.
 * No Node APIs, ipcRenderer or filesystem access reach the web page.
 */
const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, handler) {
  if (typeof handler !== 'function') return () => {};
  const listener = (_event, payload) => {
    try { handler(payload); } catch (err) { console.error(`prsDesktop ${channel} handler failed`, err); }
  };
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('prsDesktop', {
  isDesktop: true,
  info: {
    desktop: true,
    platform: process.platform,
    arch: process.arch,
    appVersion: '2.7.0',
    versions: {
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node
    }
  },
  getInfo: () => ipcRenderer.invoke('desktop:info'),
  getServerStatus: () => ipcRenderer.invoke('desktop:server-status'),
  startServer: () => ipcRenderer.invoke('desktop:start-server'),
  stopServer: () => ipcRenderer.invoke('desktop:stop-server'),
  installServer: () => ipcRenderer.invoke('desktop:install-server'),
  openServerFolder: () => ipcRenderer.invoke('desktop:open-server-folder'),
  openAudioSettings: () => ipcRenderer.invoke('desktop:open-audio-settings'),
  toggleFullscreen: () => ipcRenderer.invoke('desktop:toggle-fullscreen'),
  openExternal: (url) => ipcRenderer.invoke('desktop:open-external', String(url)),
  getGhostSession: () => ipcRenderer.invoke('desktop:ghost-session'),
  onServerLog: (handler) => subscribe('desktop:server-log', handler),
  onServerStatus: (handler) => subscribe('desktop:server-status', handler),
  onSetupOutput: (handler) => subscribe('desktop:setup-output', handler)
});
