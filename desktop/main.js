'use strict';

/**
 * Trip Dialed — desktop shell main process.
 *
 * Phase 0 feasibility spike + Phase 1 shell (docs/desktop-app-plan.md):
 * - locked-down BrowserWindow (sandbox, contextIsolation, no Node in renderer)
 * - navigation allowlist (approved origin + auth providers + dev loopback)
 * - external links handed to the OS browser only after policy validation
 * - deny-by-default permission handler (geolocation/notifications/clipboard
 *   allowed only on the approved origin)
 * - optional desktop-session CSP (opt-in via TD_DESKTOP_CSP=1 until the
 *   staging CSP inventory lands)
 * - offline/unavailable error page with retry + open-in-browser
 * - renderer crash handling (bounded reload, then error page)
 * - minimal preload contextBridge API with no general Node access
 *
 * No server credentials, provider secrets, or session secrets live here.
 */

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, Menu, ipcMain, session, shell } = require('electron');

const config = require('./config');
const { classify } = require('./lib/url-policy');
const permissions = require('./lib/permissions');

const APP_ORIGIN = config.appOrigin();
const AUTH_ORIGINS = config.authOrigins();
const ERROR_HTML = path.join(__dirname, 'error.html');

function localIndexPath() {
  const candidates = [
    path.join(__dirname, '..', 'public', 'index.html'),
    path.join(process.resourcesPath || '', 'public', 'index.html'),
    path.join(__dirname, 'public', 'index.html'),
  ];
  for (const p of candidates) {
    try { if (p && fs.existsSync(p)) return p; } catch (_) {}
  }
  return '';
}

function loadAppTarget(win) {
  if (!win) return;
  const local = localIndexPath();
  if (local) {
    win.loadFile(local).catch(() => { showErrorPage(-1, 'local app bundle not loadable'); });
    return;
  }
  win.loadURL(APP_ORIGIN);
}

let mainWindow = null;
let crashCount = 0;
let lastRevertAt = 0;
const MAX_CRASH_RELOADS = 3;
const REVERT_COOLDOWN_MS = 3000;

function versions() {
  return {
    app: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  };
}

/** Redacted diagnostics — origin and mode only, never secrets. */
function diagnostics() {
  return { origin: APP_ORIGIN, mode: config.mode(), versions: versions() };
}

function openSafely(url) {
  const policy = classify(url, { appOrigin: APP_ORIGIN, authOrigins: AUTH_ORIGINS });
  if (policy.decision !== 'external') return;
  try {
    shell.openExternal(url);
  } catch (_) {
    // Non-fatal: the link is simply not opened.
  }
}

function showErrorPage(code, desc) {
  crashCount = 0;
  if (!mainWindow) return;
  mainWindow.loadFile(ERROR_HTML, {
    query: {
      origin: APP_ORIGIN,
      code: String(code || ''),
      desc: String(desc || ''),
    },
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 940,
    minHeight: 600,
    title: 'Trip Dialed',
    backgroundColor: '#0b1220',
    show: false,
    // Runtime window/taskbar icon (Windows/Linux). macOS uses the app
    // bundle icon embedded by electron-builder from build/icon.png.
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      nodeIntegrationInWorker: false,
      webviewTag: false,
      allowRunningInsecureContent: false,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());

  // ── Navigation policy ─────────────────────────────────────────────
  // window.open / target=_blank: internal targets open in-window; anything
  // else is validated and handed to the OS browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const policy = classify(url, { appOrigin: APP_ORIGIN, authOrigins: AUTH_ORIGINS });
    if (policy.decision === 'internal') {
      // Never rely on popup preference inheritance: pin the same locked-down
      // webPreferences explicitly on any window the app opens in-window.
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            webSecurity: true,
            nodeIntegrationInWorker: false,
            webviewTag: false,
            allowRunningInsecureContent: false,
          },
        },
      };
    }
    openSafely(url);
    return { action: 'deny' };
  });

  // Top-level in-window navigation: only approved origins may navigate the
  // window; external links go to the OS browser instead.
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const policy = classify(url, { appOrigin: APP_ORIGIN, authOrigins: AUTH_ORIGINS });
    if (policy.decision === 'internal') return;
    event.preventDefault();
    openSafely(url);
  });

  // Safety net: `will-navigate` fires for navigation *starts*, but a
  // server-side redirect (302) from the app origin to an external http(s)
  // origin commits without a new will-navigate. did-navigate sees the final
  // URL, so any committed non-internal landing (external or block) pulls the
  // window back to the app origin. Our own bundled error page (file:) is the
  // only file: navigation and is excluded.
  mainWindow.webContents.on('did-navigate', (_event, url) => {
    if (url.indexOf('file:') === 0) return; // bundled error page
    const policy = classify(url, { appOrigin: APP_ORIGIN, authOrigins: AUTH_ORIGINS });
    const now = Date.now();
    // Cooldown: if the app origin itself ever serves a redirect chain to an
    // external origin, avoid a hot revert loop while still protecting the
    // shell against a single external landing.
    if (policy.decision !== 'internal' && mainWindow && now - lastRevertAt > REVERT_COOLDOWN_MS) {
      lastRevertAt = now;
      loadAppTarget(mainWindow);
    }
  });

  // ── Failure handling ──────────────────────────────────────────────
  mainWindow.webContents.on('did-fail-load', (_e, code, desc, _url, isMainFrame) => {
    if (!isMainFrame) return;
    if (code === -3 /* ERR_ABORTED — user cancelled / redirected */) return;
    showErrorPage(code, desc);
  });

  mainWindow.webContents.on('render-process-gone', (_e, details) => {
    if (details.reason === 'clean-exit') return;
    crashCount += 1;
    if (crashCount > MAX_CRASH_RELOADS) {
      showErrorPage(-1, 'renderer crashed repeatedly');
      return;
    }
    if (mainWindow) loadAppTarget(mainWindow);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  loadAppTarget(mainWindow);
}

// ── Permissions: deny by default ───────────────────────────────────────
function installPermissionHandlers() {
  const allowLocalBundle = !!localIndexPath();
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const url = (details && details.requestingUrl) || webContents.getURL();
    callback(permissions.decide(permission, url, { appOrigin: APP_ORIGIN, allowLocalBundle }));
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission, requestingOrigin) => {
    return permissions.decide(permission, requestingOrigin, { appOrigin: APP_ORIGIN, allowLocalBundle }));
  });
}

// ── Desktop-session CSP (opt-in until the staging inventory lands) ────
function installDesktopCsp() {
  if (process.env.TD_DESKTOP_CSP !== '1') return;
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (details.resourceType !== 'mainFrame' && details.resourceType !== 'subFrame') {
      return callback({});
    }
    const headers = Object.assign({}, details.responseHeaders);
    headers['Content-Security-Policy'] = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' https://unpkg.com",
      "style-src 'self' 'unsafe-inline' https://unpkg.com",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      "connect-src 'self' https:",
      "media-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
    ].join('; ');
    callback({ responseHeaders: headers });
  });
}

// ── Narrow IPC surface (preload is the only caller) ───────────────────
function installIpc() {
  ipcMain.handle('desktop:open-external', (_event, url) => {
    const policy = classify(String(url || ''), { appOrigin: APP_ORIGIN, authOrigins: AUTH_ORIGINS });
    if (policy.decision !== 'external') return { ok: false, reason: policy.reason };
    try {
      shell.openExternal(String(url));
      return { ok: true };
    } catch (_) {
      return { ok: false, reason: 'failed' };
    }
  });

  ipcMain.handle('desktop:versions', () => versions());

  ipcMain.handle('desktop:diagnostics', () => diagnostics());

  ipcMain.handle('desktop:retry', () => {
    if (mainWindow) mainWindow.loadURL(APP_ORIGIN);
    return { ok: true };
  });
}

// ── Native menu ───────────────────────────────────────────────────────
function installMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      role: 'fileMenu',
      submenu: [isMac ? { role: 'close' } : { role: 'quit' }],
    },
    { role: 'editMenu' },
    {
      role: 'viewMenu',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools', visible: config.isDevelopment() },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ── Boot ──────────────────────────────────────────────────────────────
const SMOKE = process.argv.indexOf('--smoke') !== -1;

app.whenReady().then(() => {
  installPermissionHandlers();
  installDesktopCsp();
  installIpc();
  installMenu();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  if (SMOKE) {
    // CI/dev smoke: load the origin, report the document title, exit.
    const timer = setTimeout(() => {
      console.log(JSON.stringify({ ok: false, reason: 'timeout' }));
      app.exit(1);
    }, 20000);
    mainWindow.webContents.once('did-finish-load', () => {
      mainWindow.webContents.executeJavaScript('document.title').then((title) => {
        clearTimeout(timer);
        console.log(JSON.stringify({ ok: true, title: String(title) }));
        app.exit(0);
      }, () => {
        clearTimeout(timer);
        console.log(JSON.stringify({ ok: false, reason: 'title-unavailable' }));
        app.exit(1);
      });
    });
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
