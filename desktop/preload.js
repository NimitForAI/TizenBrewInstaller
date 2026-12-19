'use strict';
// Minimal bridge: the UI only needs to tell the app that sign-in finished, and hear when the user closed it.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tbiDesktop', {
    signInDone: () => ipcRenderer.send('signin-done'),
    onSignInClosed: (fn) => ipcRenderer.on('signin-closed', () => fn())
});
