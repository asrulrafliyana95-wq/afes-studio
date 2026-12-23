const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('afesDesktop', Object.freeze({
  isElectron: true,
  openGoogleAuth(url) {
    return ipcRenderer.invoke('afes:open-google-auth', String(url || ''));
  },
  getProviderCredential(provider) {
    return ipcRenderer.invoke('afes:provider-credential:get', String(provider || ''));
  },
  saveProviderCredential(provider, key) {
    return ipcRenderer.invoke('afes:provider-credential:save', String(provider || ''), String(key || ''));
  },
  onOAuthCallback(callback) {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('afes:oauth-callback', listener);
    return () => ipcRenderer.removeListener('afes:oauth-callback', listener);
  },
}));
