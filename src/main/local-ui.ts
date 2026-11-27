import { protocol } from 'electron';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const home = 'app://desktop/index.html';
const assets = new Map([
  [home, ['index.html', 'text/html; charset=utf-8']],
  ['app://desktop/ui.js', ['ui.js', 'text/javascript; charset=utf-8']],
  ['app://desktop/ui.css', ['ui.css', 'text/css; charset=utf-8']],
  ['app://desktop/Meu-Navegador.ico', ['Meu-Navegador.ico', 'image/vnd.microsoft.icon']],
  ['app://desktop/workspace.css', ['workspace.css', 'text/css; charset=utf-8']],
  ['app://desktop/style.css', ['style.css', 'text/css; charset=utf-8']]
]);
const policy = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob: studio-media:; media-src blob: studio-media:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";

export function registerLocalUI() {
  protocol.handle('app', async request => {
    const asset = assets.get(request.url);
    if (!asset || request.method !== 'GET') return new Response(null, { status: 404 });
    const [filename, mime] = asset;
    const bytes = await readFile(join(__dirname, filename));
    return new Response(new Uint8Array(bytes), { headers: {
      'Content-Type': mime, 'Content-Security-Policy': policy, 'X-Content-Type-Options': 'nosniff'
    } });
  });
}
