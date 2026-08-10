'use strict';

/**
 * Trip Dialed — desktop shell preload.
 *
 * Exposes a minimal, narrow API on window.tripdialedDesktop. No general
 * Node access, no filesystem, no raw ipcRenderer surface. Every action is
 * re-validated in the main process.
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tripdialedDesktop', {
  platform: process.platform,

  /** Open an http(s) link in the OS browser. Validated again in main. */
  openExternal: (url) => ipcRenderer.invoke('desktop:open-external', String(url)),

  /** Redacted version info. */
  getVersions: () => ipcRenderer.invoke('desktop:versions'),

  /** Redacted diagnostics (origin + mode + versions, no secrets). */
  getDiagnostics: () => ipcRenderer.invoke('desktop:diagnostics'),

  /** Reload the hosted app (used by the error page). */
  retry: () => ipcRenderer.invoke('desktop:retry'),
});
