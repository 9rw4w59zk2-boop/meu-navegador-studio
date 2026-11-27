import {windowIcon} from './windows-brand';
import { BrowserWindow, safeStorage } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export interface Credentials { username: string; password: string }

export async function unseal(secret:Buffer):Promise<Credentials>{
  try{
    const value=JSON.parse((await safeStorage.decryptStringAsync(secret)).result);
    if(typeof value?.username!=='string' || !value.username || typeof value.password!=='string')throw new Error();
    return {username:value.username,password:value.password};
  }catch{throw new Error('Proxy autenticado: o Windows não conseguiu ler as credenciais.')}
}

export async function seal(value: Credentials): Promise<Buffer> {
  if (!await safeStorage.isAsyncEncryptionAvailable()) throw new Error('Proteção de credenciais indisponível.');
  return safeStorage.encryptStringAsync(JSON.stringify(value));
}

export function promptCredentials(parent: BrowserWindow, endpoint: string, purpose:'proxy'|'renewal'='proxy'): Promise<Credentials | null> {
  const url = pathToFileURL(join(__dirname, 'credentials.html')).href+(purpose==='renewal'?'?renewal':'');
  const win = new BrowserWindow({ icon:windowIcon, parent, modal: true, show: false, width: 480, height: 390,
    title: (purpose==='renewal'?'Token da API · ':'Credenciais · ') + endpoint, webPreferences: { partition: 'proxy-credential-entry',
      preload: join(__dirname, 'credential-input.cjs'), nodeIntegration: false, contextIsolation: true,
      sandbox: true, devTools: false, navigateOnDragDrop: false } });
  win.removeMenu();
  const page = win.webContents;
  page.on('page-title-updated', e => e.preventDefault());
  page.setWindowOpenHandler(() => ({ action: 'deny' }));
  page.on('will-frame-navigate', e => e.preventDefault());
  return new Promise((resolve, reject) => {
    win.once('closed', () => resolve(null));
    page.ipc.on('credential-input', (event, username, password) => {
      if (event.senderFrame !== page.mainFrame || event.senderFrame?.url !== url) return;
      if (typeof username !== 'string' || !username || username.length > 512 ||
          typeof password !== 'string' || password.length > 2048) return;
      if(purpose==='renewal' && (username!=='bearer'||!/^[-A-Za-z0-9._~+/]+=*$/.test(password)))return;
      resolve({ username, password });
      win.close();
    });
    page.on('render-process-gone', () => { if (!win.isDestroyed()) win.destroy(); });
    win.loadURL(url).then(() => { if (!win.isDestroyed()) win.show(); }).catch(() => {
      reject(new Error('Falha ao abrir a janela de credenciais.'));
      if (!win.isDestroyed()) win.destroy();
    });
  });
}
