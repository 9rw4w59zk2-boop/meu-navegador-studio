/**
 * Experimento ISOLADO — nao mexe no Studio.
 *
 * Sobe o Chromium 160 com CDP, conecta com playwright-core DESTE folder
 * (idealmente ja patchado pelo Rebrowser) e mede hasCDP na pagina.
 *
 * Uso (Windows, Prompt):
 *   cd experimentos\\teste-hascdp-sem-runtime-enable
 *   npm run setup
 *   node teste.mjs --chrome "C:\\...\\managed-engines\\privacy160-...\\chrome.exe"
 *
 * Comparar COM leak (Runtime.enable normal):
 *   set REBROWSER_PATCHES_RUNTIME_FIX_MODE=0
 *   node teste.mjs --chrome "..."
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { probeHasCdpSource } from './probe-hascdp.js';

function arg(name, fallback = '') {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

const chrome = arg('--chrome') || process.env.STUDIO_PRIVACY160_CHROME || '';
const url = arg('--url', '');
const keepMs = Number(arg('--keep-ms', '8000')) || 8000;
const mode = process.env.REBROWSER_PATCHES_RUNTIME_FIX_MODE === '0' ? 'COM Runtime.enable (leak ligado)' : 'SEM Runtime.enable persistente (patch Rebrowser)';

if (!chrome) {
  console.error('Passe --chrome caminho\\chrome.exe do Privacy160');
  process.exit(2);
}

const userData = await mkdtemp(join(tmpdir(), 'studio-hascdp-'));
const port = await new Promise((resolve, reject) => {
  const s = createServer((_q, r) => {
    r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    r.end('<!doctype html><title>hasCDP probe</title><body>probe</body>');
  });
  s.listen(0, '127.0.0.1', () => resolve(s.address().port));
  s.on('error', reject);
  // keep server for test lifetime
  globalThis.__probeServer = s;
});
const probeUrl = url || `http://127.0.0.1:${port}/`;

const debugPort = 19222 + Math.floor(Math.random() * 1000);
const child = spawn(chrome, [
  `--user-data-dir=${userData}`,
  `--remote-debugging-port=${debugPort}`,
  '--remote-debugging-address=127.0.0.1',
  '--no-first-run',
  '--no-default-browser-check',
  probeUrl,
], { stdio: 'ignore', windowsHide: false });

let browser;
try {
  const deadline = Date.now() + 60000;
  let lastErr;
  while (Date.now() < deadline) {
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`, { timeout: 3000 });
      break;
    } catch (e) {
      lastErr = e;
      await sleep(300);
    }
  }
  if (!browser) throw lastErr || new Error('connectOverCDP falhou');

  const context = browser.contexts()[0] || await browser.newContext({ viewport: null });
  const page = context.pages()[0] || await context.newPage();
  if (page.url() === 'about:blank' || !page.url().startsWith(probeUrl.split('#')[0])) {
    await page.goto(probeUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
  }

  // Give Playwright a moment to attach / enable domains as it normally would.
  await sleep(500);
  const result = await page.evaluate(probeHasCdpSource());

  const report = {
    ok: true,
    mode,
    env: process.env.REBROWSER_PATCHES_RUNTIME_FIX_MODE ?? '(unset = patch ativo)',
    chrome,
    probeUrl,
    result,
    verdict: result.hasCDP
      ? 'AINDA DETECTA hasCDP nestes probes'
      : 'Probes locais NAO dispararam hasCDP',
  };

  const out = join(process.cwd(), 'ultimo-resultado.json');
  await writeFile(out, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  console.log('\nSalvo em', out);

  await sleep(keepMs);
} finally {
  try { await browser?.close(); } catch { /* ignore */ }
  try { child.kill(); } catch { /* ignore */ }
  await sleep(500);
  await rm(userData, { recursive: true, force: true }).catch(() => {});
  try { globalThis.__probeServer?.close(); } catch { /* ignore */ }
}
