import { contextBridge } from 'electron';

contextBridge.exposeInMainWorld('wildstrata', Object.freeze({ version: '0.1.0' }));
