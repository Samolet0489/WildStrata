import { app, BrowserWindow, Menu, protocol, session } from 'electron';
import { readFile } from 'node:fs/promises';
import { installIpc } from './ipc.js';
import { WorldStore } from './storage.js';
import { extname, resolve, sep } from 'node:path';

const origin = 'wildstrata://game';
const entry = origin + '/index.html';
protocol.registerSchemesAsPrivileged([{
  scheme: 'wildstrata',
  privileges: { standard: true, secure: true, supportFetchAPI: true },
}]);

app.setName('WildStrata');
app.setAppUserModelId('com.wildstrata.game');

const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

async function openWindow() {
  const assets = resolve(app.getAppPath(), 'dist');
  protocol.handle('wildstrata', async request => {
    try {
      const url = new URL(request.url);
      const path = resolve(assets, '.' + decodeURIComponent(url.pathname));
      const type = mime[extname(path)];
      if (url.host !== 'game' || request.method !== 'GET' || !path.startsWith(assets + sep) || !type) {
        return new Response(null, { status: 404 });
      }
      const bytes = await readFile(path);
      return new Response(new Uint8Array(bytes), { headers: {
        'Content-Type': type,
        'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
        'X-Content-Type-Options': 'nosniff',
      } });
    } catch {
      return new Response(null, { status: 404 });
    }
  });
  const allowPointer = (permission: string, url: string) =>
    permission === 'pointerLock' && (url === origin || url === entry);
  session.defaultSession.setPermissionCheckHandler((_contents, permission, url) => allowPointer(permission, url));
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) =>
    callback(details.isMainFrame && allowPointer(permission, details.requestingUrl)));
  session.defaultSession.webRequest.onBeforeRequest((request, callback) =>
    callback({ cancel: !request.url.startsWith(origin + '/') }));
  Menu.setApplicationMenu(null);
  const window = new BrowserWindow({
    title: 'WildStrata',
    width: 1280, height: 800, minWidth: 640, minHeight: 480,
    backgroundColor: '#17201c',
    icon: resolve(app.getAppPath(), 'assets/branding/icon.png'),
    webPreferences: {
      preload: resolve(app.getAppPath(), 'dist-electron/electron/preload.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.webContents.on('will-attach-webview', event => event.preventDefault());
  window.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') {
      event.preventDefault();
      if (!input.isAutoRepeat) window.setFullScreen(!window.isFullScreen());
    }
  });
  const store = new WorldStore(app.getPath('userData'));
  // Surface storage setup errors through the normal renderer error flow.
  await store.prepare().catch(error => console.error('Storage setup failed', error));
  let authorized = false;
  let draining = false;
  const ipc = installIpc(window, store, entry, () => { authorized = true; window.close(); });
  window.on('close', event => {
    if (draining) return;
    event.preventDefault();
    if (!authorized && ipc.requestClose()) return;
    authorized = true;
    void ipc.drain().then(() => {
      if (window.isDestroyed()) return;
      draining = true;
      window.close();
    });
  });
  window.on('enter-full-screen', () => window.webContents.send('window:fullscreen-changed', true));
  window.on('leave-full-screen', () => window.webContents.send('window:fullscreen-changed', false));
  await window.loadURL(entry);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    const window = BrowserWindow.getAllWindows()[0];
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(openWindow).catch(error => {
    console.error(error);
    app.quit();
  });
}

