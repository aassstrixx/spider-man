// The only door between the page and the computer (see src/desktop/bridge.ts).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  quit: () => ipcRenderer.send('quit'),
  setFullscreen: (on) => ipcRenderer.send('fullscreen:set', !!on),
  isFullscreen: () => ipcRenderer.invoke('fullscreen:get'),
  onFullscreen: (listener) => { ipcRenderer.on('fullscreen', (_event, on) => listener(on)); },
  listData: () => ipcRenderer.invoke('data:list'),
});
