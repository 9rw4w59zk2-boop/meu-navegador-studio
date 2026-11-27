import {windowIcon} from './windows-brand';
import { BrowserWindow, session, type Session } from 'electron';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { OpenResult } from '../shared/bridge';
import { httpsAddress } from '../shared/address';
import { log } from './log';
import { inspectorAsset, inspectorContents } from './inspector';
import { inspectorHome } from '../shared/inspector';
import { observationPages, targetsObserver } from './agent-observer';

export const startPage = 'app://inicio/index.html';
const configured = new WeakSet<Session>();
export const readyProfileRoutes = new WeakSet<Session>();

export function browsingSession(partition: string): Session {
  const ses = session.fromPartition(partition);
  if (configured.has(ses)) return ses;
  configured.add(ses);
  ses.setPermissionRequestHandler((_contents, _permission, reply) => reply(false));
  ses.setPermissionCheckHandler(() => false);
  ses.setDevicePermissionHandler(() => false);
  ses.on('will-download', event => event.preventDefault());
  ses.webRequest.onBeforeRequest((request, answer) => {
    const observation = observationPages.get(request.webContentsId ?? -1);
    if (observation) {
      answer({cancel: !readyProfileRoutes.has(ses) || !observation.has(request.url)});
      return;
    }
    if (targetsObserver(request.url)) {
      answer({cancel:true});
      return;
    }
    if (inspectorContents.has(request.webContentsId ?? -1)) {
      answer({ cancel: !request.url.startsWith('app://inspector/') ||
        (request.resourceType === 'mainFrame' && request.url !== inspectorHome) });
      return;
    }
    const pendingRoute = partition.startsWith('persist:perfil-') && !readyProfileRoutes.has(ses);
    answer({ cancel: (pendingRoute && /^(https?|wss?):/.test(request.url)) ||
      (request.resourceType === 'mainFrame' && !allowedPage(request.url)) });
  });
  ses.protocol.handle('app', async request => {
    if (request.url.startsWith('app://inspector/'))
      return inspectorAsset(request, file => readFile(join(__dirname, file), 'utf8'));
    const files: Record<string, [string, string]> = {
      [startPage]: ['start.html', 'text/html'],
      'app://inicio/start.js': ['start.js', 'text/javascript'],
      'app://inicio/style.css': ['style.css', 'text/css']
    };
    const asset = files[request.url];
    if (!asset || request.method !== 'GET') return new Response(null, { status: 404 });
    return new Response(await readFile(join(__dirname, asset[0]), 'utf8'), { headers: {
      'Content-Type': asset[1] + '; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; style-src 'self'; script-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    } });
  });
  return ses;
}

function allowedPage(url: string) { return url === startPage || !!httpsAddress(url); }

export function updateGuestTitle(guest: BrowserWindow, profileName?: string) {
  const origin = httpsAddress(guest.webContents.getURL())?.origin ?? 'Nova navegação';
  guest.setTitle(profileName ? origin + ' — ' + profileName : origin);
}

export function guestWindow(parent: BrowserWindow, ses: Session, profileName?: () => string): BrowserWindow {
  const guest = new BrowserWindow({ icon:windowIcon,
    parent, width: 1000, height: 740, show: false, title: 'Navegação',
    webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false,
      webSecurity: true, navigateOnDragDrop: false, devTools: false, disableHtmlFullscreenWindowResize: true }
  });
  guest.removeMenu();
  const page = guest.webContents;
  page.setWindowOpenHandler(() => ({ action: 'deny' }));
  page.on('will-frame-navigate', event => {
    if (event.isMainFrame && !allowedPage(event.url)) event.preventDefault();
  });
  page.on('will-redirect', event => {
    if (event.isMainFrame && !allowedPage(event.url)) event.preventDefault();
  });
  guest.on('page-title-updated', event => event.preventDefault());
  page.on('did-navigate', () => updateGuestTitle(guest, profileName?.()));
  page.on('did-fail-load', (_event, code, _description, _url, main) => {
    if (main) log('navigation-failed', code);
  });
  page.on('render-process-gone', (_event, details) => {
    log('guest-renderer-gone', details.reason);
    if (!guest.isDestroyed()) guest.destroy();
  });
  return guest;
}

export async function showPage(guest: BrowserWindow, address: string): Promise<OpenResult> {
  const timer = setTimeout(() => { if (!guest.isDestroyed()) guest.destroy(); }, 30000);
  try {
    await guest.loadURL(address);
    guest.show();
    log('guest-opened');
    return { ok: true };
  } catch {
    if (!guest.isDestroyed()) guest.destroy();
    log('guest-open-failed');
    return { ok: false, message: 'Não foi possível abrir o site. Verifique o endereço, a conexão e o certificado.' };
  } finally {
    clearTimeout(timer);
  }
}

export function openTemporary(value: unknown, parent: BrowserWindow): Promise<OpenResult> | OpenResult {
  const address = httpsAddress(value);
  if (!address) return { ok: false, message: 'Use um endereço HTTPS válido, sem usuário ou senha na URL.' };
  return showPage(guestWindow(parent, browsingSession('temporary-browsing')), address.href);
}
