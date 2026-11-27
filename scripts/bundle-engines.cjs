// electron-builder afterPack: ship only catalogued, verified binary packages.
const {createHash} = require('node:crypto');
const {createReadStream, createWriteStream} = require('node:fs');
const {mkdir, rm} = require('node:fs/promises');
const {join} = require('node:path');
const {Transform} = require('node:stream');
const {pipeline} = require('node:stream/promises');
const selected = require('../resources/engine-packages/bundled.json');
const catalog = require('../resources/engine-packages/distribution.json');

module.exports = async ({appOutDir}) => {
  const local = process.env.STUDIO_ENGINE_PACKAGES;
  const base = process.env.STUDIO_ENGINE_BASE_URL;
  if (!local && !base) throw Error('Configure STUDIO_ENGINE_PACKAGES ou STUDIO_ENGINE_BASE_URL para empacotar os motores aprovados.');
  const dest = join(appOutDir, 'resources', 'bundled-engines');
  await mkdir(dest, {recursive:true});
  for (const id of selected) {
    const entry = catalog.releases.find(item => item.id === id);
    if (!entry || entry.file !== id + '.zip') throw Error('Motor ausente do catálogo: ' + id);
    let input;
    if (local) {
      input = createReadStream(join(local, entry.file));
    } else {
      const url = new URL(entry.file, base.endsWith('/') ? base : base + '/');
      if (url.protocol !== 'https:' || url.username || url.password) throw Error('A origem dos pacotes deve usar HTTPS.');
      const response = await fetch(url, {signal:AbortSignal.timeout(600000)});
      if (!response.ok || !response.body || !response.url.startsWith('https://')) throw Error('Falha ao obter ' + entry.file);
      input = response.body;
    }
    const target = join(dest, entry.file);
    const hash = createHash('sha256');
    let bytes = 0;
    const check = new Transform({transform(chunk, encoding, done) {
      bytes += chunk.length;
      if (bytes > entry.bytes) return done(Error('Tamanho excedido: ' + id));
      hash.update(chunk);
      done(null, chunk);
    }});
    try {
      await pipeline(input, check, createWriteStream(target));
      if (bytes !== entry.bytes || hash.digest('hex') !== entry.sha) throw Error('SHA-256 ou tamanho incorreto: ' + id);
    } catch (error) {
      await rm(target, {force:true});
      throw error;
    }
  }
};
