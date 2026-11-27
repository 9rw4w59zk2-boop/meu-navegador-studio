import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { execFileSync } from 'node:child_process';
import { _electron as electron } from 'playwright-core';

assert.equal(process.platform, 'win32');
assert.ok(process.env.GITHUB_ACTIONS && process.env.STUDIO_INSTALL);
let executablePath = join(process.env.STUDIO_INSTALL, 'Meu Navegador Studio.exe');
const evidence = 'test-results/homologacao';
await mkdir(evidence, { recursive: true });
const results = {};
async function check(name, run) {
  console.log('Início:', name);
  try {
    results[name] = { status: 'ok', detail: await run() };
  } catch (error) {
    results[name] = { status: 'falhou', detail: error.stack };
    process.exitCode = 1;
  }
  console.log(name, JSON.stringify(results[name]));
  await writeFile(join(evidence, 'resultados.json'), JSON.stringify(results, null, 2));
}
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWZkAAAAASUVORK5CYII=', 'base64');
const appFixture = createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json');
  const path = new URL(req.url, 'http://localhost').pathname;
  if (path === '/system_stats') return res.end('{"system":{"comfyui_version":"fixture"}}');
  if (path === '/prompt' && req.method === 'POST') return res.end('{"prompt_id":"media-fixture"}');
  if (path === '/history/media-fixture') return res.end(JSON.stringify({
    'media-fixture': { status: { completed: true }, outputs: { '1': { images: [
      { filename: 'pixel.png', type: 'output', subfolder: '' }
    ] } } }
  }));
  if (path === '/view') return res.end(png);
  res.writeHead(404).end();
});
await new Promise((resolve, reject) => {
  appFixture.once('error', reject);
  appFixture.listen(8188, '127.0.0.1', resolve);
});

let app;
let page;
let id;
const settings = { name: 'Perfil sintético editado', group: 'Homologação', home: '', tags: 'fixture' };
const endpoint = { scheme: 'http', host: '127.0.0.1', port: 18080 };
const cookieUrl = 'https://example.test/';
const studio = (method, ...args) => page.evaluate(([name, values]) => window.desktop.studio[name](...values), [method, args]);
const profiles = (method, ...args) => page.evaluate(([name, values]) => window.desktop.profiles[name](...values), [method, args]);
async function launch() {
  app = await electron.launch({ executablePath, timeout: 45_000 });
  page = await app.firstWindow({ timeout: 45_000 });
  await page.getByRole('navigation', { name: 'Navegação principal' }).waitFor();
}
async function waitFor(read, accepts, seconds = 35) {
  const end = Date.now() + seconds * 1000;
  let value;
  do {
    value = await read();
    if (accepts(value)) return value;
    await delay(500);
  } while (Date.now() < end);
  throw Error('Condição não atingida: ' + JSON.stringify(value));
}
async function runningStudio() {
  const output = execFileSync('powershell.exe', ['-NoProfile', '-Command',
    "Get-Process -Name 'Meu Navegador Studio' -ErrorAction Ignore | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object Id, Path | ConvertTo-Json -Compress; exit 0"
  ], { encoding: 'utf8', timeout: 10_000 }).trim();
  const processes = output ? [JSON.parse(output)].flat() : [];
  return Promise.all(processes.filter(({ Path }) => Path).map(async process => {
    const packageFile = join(dirname(process.Path), 'resources', 'app', 'package.json');
    const { version } = await readFile(packageFile, 'utf8').then(JSON.parse, () => ({}));
    return { ...process, Version: version };
  }));
}
try {
  await check('instalação de controle', async () => {
    await launch();
    const runtime = await page.evaluate(() => window.desktop.runtime());
    assert.equal(runtime.app, '0.2.99');
    return runtime;
  });
  if (!page) throw Error('Instalação sem interface acessível.');
  await check('criação e edição de perfil', async () => {
    id = await profiles('create', { ...settings, name: 'Perfil sintético inicial' });
    await profiles('edit', id, settings);
    const result = (await profiles('list')).find(item => item.id === id);
    for (const [key, value] of Object.entries(settings)) assert.equal(result[key], value);
    await page.getByText(settings.name, { exact: true }).first().waitFor();
    return { id, settings };
  });
  await check('catálogo sintético: cookie, sessão e proxy', async () => {
    await profiles('openNormal', id);
    const guest = await waitFor(() => app.windows().find(win => win.url().startsWith('app://inicio/')), Boolean);
    await guest.evaluate(() => localStorage.setItem('homologacao-session', 'fixture'));
    await app.evaluate(async ({ session }, { id, url }) => {
      const cookies = session.fromPartition('persist:perfil-' + id).cookies;
      await cookies.set({ url, name: 'fixture-persistent', value: 'before-update',
        expirationDate: Math.floor(Date.now() / 1000) + 86400, secure: true });
      await cookies.flushStore();
    }, { id, url: cookieUrl });
    await profiles('close', id);
    assert.equal(await profiles('setProxy', id, endpoint, 'none'), true);
    const saved = (await profiles('list')).find(row => row.id === id);
    assert.deepEqual({ scheme: saved.proxy.scheme, host: saved.proxy.host, port: saved.proxy.port }, endpoint);
    return saved.proxy;
  });
  await check('navegação da interface', async () => {
    const sections = ['Hardware', 'Criação', 'Galeria', 'OBS', 'Prompts', 'Lives VPS', 'Computadores', 'Testes locais', 'Atualizações', 'Configurações'];
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const name of sections) {
      await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name, exact: true }).click();
      await page.getByRole('heading', { name, level: 1, exact: true }).waitFor({ timeout: 5_000 });
    }
    assert.deepEqual(errors, []);
    return sections;
  });
  await check('hardware do runner', async () => {
    await studio('hardware');
    await delay(500);
    const data = await studio('hardware');
    assert.ok(data.cpu.logicalCount > 0 && data.memory.totalBytes > 0 && data.studioWorkingSetBytes > 0);
    assert.ok(data.cpu.utilizationPercent >= 0 && data.cpu.utilizationPercent <= 100);
    return data;
  });
  await check('ComfyUI sintético e galeria', async () => {
    assert.equal((await studio('comfyStatus', 8188)).version, 'fixture');
    const job = await studio('submitWorkflow', 8188, '{"1":{"class_type":"SaveImage","inputs":{}}}');
    assert.equal((await studio('jobStatus', 8188, job)).state, 'done');
    const name = await studio('saveToGallery', 8188, job, 0);
    const item = (await studio('gallery')).find(row => row.name === name);
    assert.equal(item.size, png.length);
    const catalog = await app.evaluate(({ app }) => app.getPath('userData'));
    assert.deepEqual(await readFile(join(catalog, 'studio-gallery', name)), png);
    return item;
  });
  await check('composição local de prompt', async () => {
    const result = await studio('composePrompt', 'image', 'Barco de teste', 'aquarela', '');
    assert.match(result, /Barco de teste/);
    assert.match(result, /aquarela/);
    return result;
  });
  await check('grade, captura e cronômetro', async () => {
    const [display] = await studio('qaDisplays');
    const records = await studio('qaOpen', 2, display.id, 6);
    assert.equal(records.length, 2);
    try {
      await studio('qaFocus', records[0].id);
      assert.match(await studio('qaCapture', records[0].id), /^data:image\/png;base64,/);
      const bounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()
        .filter(win => win.webContents.getURL().startsWith('data:'))
        .map(win => win.getBounds()));
      assert.equal(bounds.length, 2);
      const [a, b] = bounds;
      assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);
      await waitFor(() => studio('qaList'), list => list.length === 0, 15);
      return bounds;
    } finally {
      await studio('qaClose');
    }
  });
  await check('consulta oficial no aplicativo', async () => {
    await studio('updateCheck');
    const state = await waitFor(() => studio('updateStatus'), s => s.status === 'available' || s.status === 'error');
    assert.equal(state.status, 'available', JSON.stringify(state));
    assert.equal(state.next, '0.3.0');
    return state;
  });
  await check('download e validação pelo atualizador', async () => {
    const result = await studio('updateDownload');
    assert.equal(result.status, 'ready', JSON.stringify(result));
    assert.equal(result.next, '0.3.0');
    return result;
  });
  await check('instalação e reabertura automática', async () => {
    assert.equal((await studio('updateStatus')).status, 'ready');
    const previous = app.process().pid;
    await app.evaluate(({ dialog }) => {
      const original = dialog.showMessageBox;
      dialog.showMessageBox = (parent, options) => options.title === 'Atualizar Meu Navegador Studio'
        ? Promise.resolve({ response: 1, checkboxChecked: false })
        : original(parent, options);
    });
    await studio('updateInstall').catch(error => {
      if (!/closed/i.test(String(error))) throw error;
    });
    const isUpdated = candidate => candidate.Id !== previous && /^0\.3\.0(?:\.0)?$/.test(candidate.Version);
    const processes = await waitFor(runningStudio, result => result.some(isUpdated), 90).catch(error => {
      const diagnostic = execFileSync('powershell.exe', ['-NoProfile', '-Command',
        "Get-Process | Where-Object { $_.Name -like '*Navegador*' } | Select-Object Id, Name, MainWindowTitle | ConvertTo-Json -Compress; exit 0"
      ], { encoding: 'utf8', timeout: 10_000 }).trim();
      throw Error(error.message + ' Processos do Studio: ' + diagnostic);
    });
    const updated = processes.find(isUpdated);
    executablePath = updated.Path;
    return { version: updated.Version, oldProcess: previous, newProcess: updated.Id };
  });
  await check('perfil e configurações após atualização', async () => {
    assert.equal(results['instalação e reabertura automática'].status, 'ok');
    for (const { Id } of await runningStudio()) {
      execFileSync('powershell.exe', ['-NoProfile', '-Command', `(Get-Process -Id ${Id}).CloseMainWindow()`]);
    }
    await waitFor(runningStudio, value => value.length === 0);
    await launch();
    assert.equal((await page.evaluate(() => window.desktop.runtime())).app, '0.3.0');
    const result = (await profiles('list')).find(item => item.id === id);
    for (const [key, value] of Object.entries(settings)) assert.equal(result[key], value);
    return { id, settings };
  });
  await check('cookie persistente, sessão local e proxy após atualização', async () => {
    assert.equal(results['perfil e configurações após atualização'].status, 'ok');
    const result = (await profiles('list')).find(item => item.id === id);
    assert.deepEqual({ scheme: result.proxy.scheme, host: result.proxy.host, port: result.proxy.port }, endpoint);
    const cookies = await app.evaluate(({ session }, { id, url }) =>
      session.fromPartition('persist:perfil-' + id).cookies.get({ url, name: 'fixture-persistent' }),
      { id, url: cookieUrl });
    assert.equal(cookies[0]?.value, 'before-update');
    await profiles('openNormal', id);
    const guest = await waitFor(() => app.windows().find(win => win.url().startsWith('app://inicio/')), Boolean);
    assert.equal(await guest.evaluate(() => localStorage.getItem('homologacao-session')), 'fixture');
    await profiles('close', id);
    return 'Cookie persistente, armazenamento de origem e configuração do proxy sintético preservados.';
  });
  if (results['perfil e configurações após atualização'].status === 'ok') {
    await check('consulta na versão atual', async () => {
      await studio('updateCheck');
      const state = await waitFor(() => studio('updateStatus'), s => ['current', 'error'].includes(s.status));
      assert.equal(state.current, '0.3.0');
      assert.equal(state.status, 'current', JSON.stringify(state));
      return state;
    });
  }
  await check('Chromium 159 verificado e aberto', async () => {
    const engine = (action, input) => page.evaluate(([action, input]) =>
      window.desktop.compatibilityEngine(action, input, 'chrome-testing-159.0.8154.33'), [action, input]);
    const download = engine('install');
    const timeout = new AbortController();
    let installed;
    try {
      installed = await Promise.race([download, delay(90_000, null, { signal: timeout.signal })]);
      if (!installed) {
        await engine('cancel');
        throw Error('Instalação do Chromium 159 excedeu 90 segundos no runner.');
      }
    } finally {
      timeout.abort();
    }
    assert.equal(installed.version, '159.0.8154.33');
    assert.equal(installed.installed, true);
    const created = await engine('create', { name: 'Chromium 159 sintético', home: '' });
    const profile = created.profiles.find(row => row.name === 'Chromium 159 sintético');
    try {
      const opened = await engine('open', profile.id);
      assert.equal(opened.profiles.find(row => row.id === profile.id).open, true);
    } finally {
      await engine('close', profile.id);
    }
    return installed.version;
  });
} finally {
  appFixture.closeAllConnections();
  appFixture.close();
  if (app?.process().exitCode === null) {
    const timer = setTimeout(() => app.process().kill(), 12_000);
    try {
      await Promise.race([app.close().catch(() => {}), delay(13_000, null, { ref: false })]);
    } finally {
      clearTimeout(timer);
    }
  }
}

// Todos os resultados já foram gravados mesmo quando o Electron encerra o transporte de automação.
process.exit(process.exitCode ?? 0);
