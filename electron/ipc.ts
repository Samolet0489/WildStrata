import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { storageMessage, WorldStore } from './storage.js';
import { InvalidSave } from '../src/save-format.js';

export function installIpc(window: BrowserWindow, store: WorldStore, entry: string, close: () => void) {
  let tail = Promise.resolve();
  let ready = false;
  let closing = false;
  const handlers: Record<string, (...args: unknown[]) => unknown> = {
    'world:list': () => store.list(),
    'world:create': request => store.create(request),
    'world:load': id => store.load(id),
    'world:save': (id, data) => store.save(id, data),
    'world:rename': (id, name) => store.rename(id, name),
    'world:delete': id => store.delete(id),
    'settings:read': () => store.readSettings(),
    'settings:write': settings => store.writeSettings(settings),
    'window:fullscreen': value => {
      if (typeof value !== 'boolean') throw new InvalidSave('Invalid fullscreen setting.');
      window.setFullScreen(value);
    },
    'window:exit': () => { setImmediate(() => window.close()); },
    'window:ready': () => { ready = true; },
    'window:finish-close': success => {
      if (typeof success !== 'boolean' || !closing) throw new InvalidSave('Unexpected close response.');
      closing = false;
      if (success) setImmediate(close);
    },
  };
  for (const [channel, handle] of Object.entries(handlers)) {
    ipcMain.handle(channel, (event: IpcMainInvokeEvent, ...args: unknown[]) => {
      const parent = window.webContents.mainFrame;
      if (event.sender !== window.webContents || event.senderFrame !== parent || parent.url !== entry) {
        return { ok: false, error: 'Untrusted game window.' };
      }
      const operation = tail.then(async () => {
        try {
          return { ok: true, value: await handle(...args) };
        } catch (error) {
          return { ok: false, error: storageMessage(error) };
        }
      });
      tail = operation.then(() => {});
      return operation;
    });
  }
  window.on('closed', () => {
    for (const channel of Object.keys(handlers)) ipcMain.removeHandler(channel);
  });
  return {
    drain: () => tail,
    requestClose() {
      if (!ready || window.webContents.isCrashed()) return false;
      if (!closing) {
        closing = true;
        window.webContents.send('window:close-requested');
      }
      return true;
    },
  };
}

