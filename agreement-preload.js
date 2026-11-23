const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('qingchangAgreement', {
  info: () => ipcRenderer.invoke('qingchang:agreement-info'),
  accept: (documents) => ipcRenderer.invoke('qingchang:agreement-accept', documents),
  reject: () => ipcRenderer.send('qingchang:agreement-reject')
});
