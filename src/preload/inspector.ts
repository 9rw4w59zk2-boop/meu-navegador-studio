import { contextBridge, ipcRenderer } from 'electron';
import type { Report } from '../shared/inspector';
if (process.isMainFrame) contextBridge.exposeInMainWorld('inspectorExport', {
  observed: (value: unknown) => ipcRenderer.invoke('inspector:observed', value),
  identity: () => ipcRenderer.invoke('inspector:identity'),
  browserIdentity: () => ipcRenderer.invoke('inspector:browser-identity'),
  save: (report: Report) => ipcRenderer.invoke('inspector:save', report)
});
