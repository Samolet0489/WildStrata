import { contextBridge, ipcRenderer } from 'electron';

async function request(channel: string, ...args: unknown[]) {
  const result = await ipcRenderer.invoke(channel, ...args);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

contextBridge.exposeInMainWorld('wildstrata', Object.freeze({
  list: () => request('world:list'),
  create: (data: unknown) => request('world:create', data),
  load: (id: string) => request('world:load', id),
  save: (id: string, data: unknown) => request('world:save', id, data),
  rename: (id: string, name: string) => request('world:rename', id, name),
  delete: (id: string) => request('world:delete', id),
  readSettings: () => request('settings:read'),
  writeSettings: (value: unknown) => request('settings:write', value),
  fullscreen: (value: boolean) => request('window:fullscreen', value),
  ready: () => request('window:ready'),
  finishClose: (success: boolean) => request('window:finish-close', success),
  onClose: (listener: () => void) => { ipcRenderer.on('window:close-requested', () => listener()); },
  onFullscreen: (listener: (value: boolean) => void) => {
    ipcRenderer.on('window:fullscreen-changed', (_event, value: boolean) => listener(value));
  },
  exit: () => request('window:exit'),
}));

