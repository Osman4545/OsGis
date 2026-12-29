const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('osgis', {
  engine: (c, a) => ipcRenderer.invoke('engine', c, a),
  cancel: () => ipcRenderer.invoke('cancel'),
  openData: () => ipcRenderer.invoke('openData'),
  save: (t, f) => ipcRenderer.invoke('save', t, f),
  png: r => ipcRenderer.invoke('png', r),
  capture: r => ipcRenderer.invoke('capture', r),
  pdf: (s, w, h) => ipcRenderer.invoke('pdf', s, w, h),
  open: () => ipcRenderer.invoke('open'),
  pathOf: f => webUtils.getPathForFile(f),
  onLog: cb => ipcRenderer.on('log', (_, m) => cb(m))
});
