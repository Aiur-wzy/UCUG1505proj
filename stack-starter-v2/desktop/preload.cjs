const { contextBridge, ipcRenderer } = require('electron');
if (process.isMainFrame && location.protocol === 'flock:' && location.host === 'game') {
  let background = false;
  ipcRenderer.on('game:background', (_event, hidden) => {
    background = hidden;
    window.dispatchEvent(new Event('flock-window-visibility'));
  });
  contextBridge.exposeInMainWorld('flockSerial', {
    isBackground: () => background,
    command: (id, method, data) => ipcRenderer.invoke('contact:command', id, method, data),
    subscribe: (id, receive) => {
      const listener = (_event, sender, packet) => { if (sender === id) receive(packet); };
      ipcRenderer.on('contact:packet', listener);
      return () => ipcRenderer.removeListener('contact:packet', listener);
    },
  });
}
