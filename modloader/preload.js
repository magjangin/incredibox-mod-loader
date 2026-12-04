'use strict';

// Sandbox-safe preload: uses ONLY 'electron' (no 'path'/'fs'/relative require).
// Registered via session.setPreloads / registerPreloadScript alongside the game's elec-preload.js.
const { contextBridge, ipcRenderer } = require('electron');

const bridge = {
  getPackBaseUrl: () => ipcRenderer.sendSync('ml:get-pack-base-url'),
  log: (level, msg) => ipcRenderer.send('ml:log', level, msg),
  getConfig: () => ipcRenderer.invoke('ml:get-config'),
  updateConfig: (patch) => ipcRenderer.invoke('ml:update-config', patch),
  toggleFullscreen: () => ipcRenderer.invoke('ml:toggle-fullscreen'),
  openPath: (kind) => ipcRenderer.invoke('ml:open-path', kind),
  reloadPage: () => ipcRenderer.invoke('ml:reload-page'),
  toggleDevTools: () => ipcRenderer.invoke('ml:toggle-devtools'),
  getPcPacks: () => ipcRenderer.invoke('ml:get-pc-packs'),
};

try {
  contextBridge.exposeInMainWorld('__ML_BRIDGE__', bridge);
} catch (_) {
  window.__ML_BRIDGE__ = bridge;
}
