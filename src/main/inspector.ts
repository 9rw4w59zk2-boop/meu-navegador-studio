import {windowIcon} from './windows-brand';
import { BrowserWindow, dialog, type Session, type WebContents, type IpcMainInvokeEvent } from 'electron';
import type { IdentitySnapshot } from '../shared/identity';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { inspectorHome, type Report } from '../shared/inspector';
import { encodeReport } from './inspector-report';
import { observeElectron } from './agent-observer';

export const inspectorContents = new Set<number>();
const root = 'app://inspector/';
const assets = new Map([
  ['index.html', ['inspector.html','text/html']], ['frame.html', ['frame.html','text/html']],
  ['inspector.css', ['inspector.css','text/css']], ['inspector.js', ['inspector.js','text/javascript']],
  ['compatibilidade/index.html',['compat-index.html','text/html']],
  ['compatibilidade/app.js',['compat-app.js','text/javascript']],
  ['compatibilidade/pintura.js',['compat-pintura.js','text/javascript']],
  ['worker.js', ['worker.js','text/javascript']], ['frame.js', ['frame.js','text/javascript']]
]);
export async function inspectorAsset(request: Request, read: (file: string) => Promise<string>) {
  const asset = assets.get(request.url.slice(root.length));
  if (!asset || request.method !== 'GET') return new Response(null, { status: 404 });
  const frameAncestors = request.url === root + 'frame.html' ? "'self'" : "'none'";
  const policy = "default-src 'none'; script-src 'self'; style-src 'self'; frame-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors " + frameAncestors;
  return new Response(await read(asset[0]), { headers: { 'Content-Type': asset[1] + '; charset=utf-8',
    'Content-Security-Policy': policy, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' } });
}

export function inspectorWindow(parent: BrowserWindow, session: Session, profileId: string, name: string, snapshot: (page: WebContents) => IdentitySnapshot, observed: (v: unknown) => void) {
  const win = new BrowserWindow({ icon:windowIcon, parent, show: false, width: 900, height: 760,
    title: 'Fingerprint · ' + name, webPreferences: { session, preload: join(__dirname, 'inspector-preload.cjs'),
      sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true,
      devTools: false, navigateOnDragDrop: false } });
  win.removeMenu();
  const page = win.webContents, id = page.id;
  inspectorContents.add(id);
  page.once('destroyed', () => inspectorContents.delete(id));
  page.on('page-title-updated', event => event.preventDefault());
  page.setWindowOpenHandler(() => ({ action: 'deny' }));
  page.on('will-frame-navigate', event => {
    if (event.isMainFrame || event.url !== root + 'frame.html') event.preventDefault();
  });
  page.on('will-redirect', event => event.preventDefault());
  page.on('render-process-gone', () => { if (!win.isDestroyed()) win.destroy(); });
  function trustedFrame(event: IpcMainInvokeEvent) {
    if (!event.senderFrame || event.senderFrame !== page.mainFrame || event.senderFrame.url !== inspectorHome)
      throw new Error('Origem inválida.');
  }
  page.ipc.handle('inspector:observed', (event, value) => { trustedFrame(event); observed(value); });
  let last: Awaited<ReturnType<typeof observeElectron>> | undefined;
  let pending: ReturnType<typeof observeElectron> | undefined;
  page.ipc.handle('inspector:browser-identity', async event => {
    trustedFrame(event);
    pending ??= observeElectron(profileId,session).finally(()=>{pending=undefined;});
    last=await pending;
    return last;
  });
  page.ipc.handle('inspector:identity', event => {
    trustedFrame(event);
    return snapshot(page);
  });
  page.ipc.handle('inspector:save', async (event, report: Report) => {
    trustedFrame(event);
    const validated = encodeReport(report);
    const json = JSON.stringify({...JSON.parse(validated),browserIdentity:last},null,2);
    if (json.length > 128 * 1024) throw new Error('Relatório excedeu o tamanho máximo.');
    const choice = await dialog.showSaveDialog(win, { title: 'Exportar diagnóstico', defaultPath: 'fingerprint-diagnostico.json',
      filters: [{ name: 'Relatório JSON', extensions: ['json'] }] });
    if (choice.canceled || !choice.filePath) return false;
    await writeFile(choice.filePath, json, 'utf8');
    return true;
  });
  return win;
}
