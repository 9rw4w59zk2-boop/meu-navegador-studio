import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import yaml from 'js-yaml';
import { _electron as electron } from 'playwright-core';

assert.equal(process.platform, 'win32');
assert.equal(process.env.GITHUB_ACTIONS, 'true');
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const output = 'release/studio';
const installer = `Meu-Navegador-Studio-Setup-${version}.exe`;
const manifest = yaml.load(await readFile(join(output, 'latest.yml'), 'utf8'));
assert.equal(manifest.version, version);
assert.equal(manifest.path, installer);
assert.equal(manifest.files.length, 1);
const [asset] = manifest.files;
assert.equal(asset.url, installer);
assert.equal(asset.size, (await stat(join(output, installer))).size);
const hash = createHash('sha512');
for await (const chunk of createReadStream(join(output, installer))) hash.update(chunk);
const digest = hash.digest('base64');
assert.equal(asset.sha512, digest);
assert.equal(manifest.sha512, digest);
const blockmap = JSON.parse(gunzipSync(await readFile(join(output, installer + '.blockmap'))));
assert.ok(blockmap.files.length > 0);
const channel = yaml.load(await readFile(join(output, 'win-unpacked/resources/app-update.yml'), 'utf8'));
assert.equal(channel.provider, 'github');
assert.equal([channel.owner, channel.repo].join('/'), process.env.GITHUB_REPOSITORY);
console.log(`Canal de atualizações e arquivos NSIS validados para ${version}.`);

const app = await electron.launch({ executablePath: resolve(output, 'win-unpacked/Meu Navegador Studio.exe'), timeout: 45_000 });
try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(15_000);
  const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  await nav.waitFor();
  assert.equal(await page.evaluate(async () => (await window.desktop.studio.updateStatus()).current), version);

  const editor = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Novo perfil', exact: true }).click();
  await editor.getByLabel('Nome do perfil').fill('Perfil sintético da Release');
  await editor.getByRole('button', { name: 'Criar', exact: true }).click();
  const profile = page.getByRole('row', { name: 'Perfil sintético da Release', exact: true });
  await profile.getByRole('button', { name: 'Editar', exact: true }).click();
  await editor.getByLabel('Nome do perfil').fill('Perfil sintético editado');
  await editor.getByRole('button', { name: 'Salvar perfil', exact: true }).click();
  await page.getByRole('row', { name: 'Perfil sintético editado', exact: true }).waitFor();
  console.log('Formulários de criação e edição validados no aplicativo empacotado.');

  await nav.getByRole('button', { name: 'Galeria', exact: true }).click();
  await page.getByRole('heading', { name: 'Galeria de mídia' }).waitFor();
  await page.evaluate(() => window.desktop.studio.openGallery());
  const catalog = await app.evaluate(({ app }) => app.getPath('userData'));
  assert.ok((await stat(join(catalog, 'studio-gallery'))).isDirectory());
  console.log('A pasta real da galeria foi entregue ao shell do Windows.');
} finally {
  await app.close();
}
