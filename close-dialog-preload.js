const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('closeDialog', {
  choose: (action, remember) => ipcRenderer.send('qingchang:close-dialog-choice', action, remember === true)
});
