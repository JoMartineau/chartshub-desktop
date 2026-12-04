'use strict';
const { contextBridge, ipcRenderer } = require('electron');
if (location.protocol === 'chartshub-companion:' && location.hostname === 'app') {
  const languageArg = (typeof process !== 'undefined' && Array.isArray(process.argv) ? process.argv : []).find(value => value.startsWith('--chartshub-companion-language='));
  const initialLanguage = ['fr','en','es-MX','zh-Hans','ja','pt-BR','hi','ar','bn','ru','ur','id'].includes(languageArg?.split('=')[1]) ? languageArg.split('=')[1] : 'en';
  const playerPage = location.href === 'chartshub-companion://app/ui/music-player.html' && process.isMainFrame !== false;
  const panelPage = location.href === 'chartshub-companion://app/ui/index.html' && process.isMainFrame !== false;
  const capturePage = ['song-requests.html', 'session-feed.html'].some(page => location.href === 'chartshub-companion://app/ui/' + page) && process.isMainFrame !== false;
  const gameplayMeasurements = panelPage && (typeof process !== 'undefined' && Array.isArray(process.argv) ? process.argv : []).includes('--chartshub-gameplay-measurements');
  const listen = channel => listener => {
    if (typeof listener !== 'function') throw new TypeError('Listener required');
    const handler = (_event, value) => listener(value); ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  };
  if (capturePage) contextBridge.exposeInMainWorld('ChartsHubStreamCapture', Object.freeze({
    getSnapshot: () => ipcRenderer.invoke('companion:snapshot'),
    subscribe: listen('companion:changed')
  }));
  else contextBridge.exposeInMainWorld('ChartsHubCompanion', Object.freeze({
    initialLanguage,
    ...(panelPage ? { features: Object.freeze({ gameplayMeasurements, gameWidgets: !gameplayMeasurements && (typeof process !== 'undefined' && Array.isArray(process.argv) ? process.argv : []).includes('--chartshub-game-widgets'), calibrationBeta: gameplayMeasurements && (typeof process !== 'undefined' && Array.isArray(process.argv) ? process.argv : []).includes('--chartshub-calibration-beta'), cataloguePreview: (typeof process !== 'undefined' && Array.isArray(process.argv) ? process.argv : []).includes('--chartshub-catalogue-preview') }) } : {}),
    ...(playerPage || panelPage ? { player: Object.freeze({
      subscribeSpectrum: listen('companion:player-spectrum'),
      ...(playerPage ? { subscribeAction: listen('companion:player-action') } : {})
    }) } : {}),
    getSnapshot: () => ipcRenderer.invoke('companion:snapshot'),
    subscribe(listener) {
      if (typeof listener !== 'function') throw new TypeError('Listener required');
      const handler = (_event, snapshot) => listener(snapshot);
      ipcRenderer.on('companion:changed', handler);
      return () => ipcRenderer.removeListener('companion:changed', handler);
    },
    command: (command, payload) => ipcRenderer.invoke('companion:command', command, payload)
  }));
}
// Only the main Companion panel gets this narrow bridge, never an overlay or catalogue.
if (location.href === 'chartshub-companion://app/ui/index.html' && process.isMainFrame !== false) {
  contextBridge.exposeInMainWorld('ChartsHubMaintenance', Object.freeze({
    getState: () => ipcRenderer.invoke('chartshub-maintenance:state'),
    invoke: (action,payload) => ['update.check','update.download','update.cancel','update.openRelease','update.install','update.rollback','backup.export','backup.preview','backup.apply','backup.cancel'].includes(action)
      ? ipcRenderer.invoke('chartshub-maintenance:command', action, payload) : Promise.reject(TypeError('Invalid maintenance action')),
    subscribe: callback => {
      if (typeof callback !== 'function') throw TypeError('Listener required');
      const listener = (_event, state) => callback(state);
      ipcRenderer.on('chartshub-maintenance:changed', listener);
      return () => ipcRenderer.removeListener('chartshub-maintenance:changed', listener);
    }
  }));
  contextBridge.exposeInMainWorld('ChartsHubUIBloom', Object.freeze({
    read: () => ipcRenderer.invoke('chartshub-ui-bloom:read'),
    save: settings => ipcRenderer.invoke('chartshub-ui-bloom:save', settings)
  }));
  let requested = false;
  ipcRenderer.on('chartshub-ui-bloom:ready', () => {
    if (requested) return;
    requested = true;
    const mount = () => {
      if (document.getElementById('ch-bloom-module')) return;
      const css = document.createElement('link');
      css.rel = 'stylesheet'; css.href = 'chartshub-companion://app/ui/ui-bloom.css';
      const script = document.createElement('script');
      script.id = 'ch-bloom-module'; script.type = 'module'; script.src = 'chartshub-companion://app/ui/ui-bloom.js';
      document.head.append(css, script);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true }); else mount();
  });
}
