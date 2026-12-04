'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('GameEditorFixture', {
  getState: () => ipcRenderer.invoke('game-editor-fixture:state'),
  send: (command, payload) => ipcRenderer.invoke('game-editor-fixture:command', command, payload),
  subscribe(callback) {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('game-editor-fixture:update', listener);
    return () => ipcRenderer.removeListener('game-editor-fixture:update', listener);
  }
});
