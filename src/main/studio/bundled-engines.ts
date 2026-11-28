import {lstat, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import pinned from '../../../resources/engine-packages/bundled.json';
import builds160 from '../../../resources/engine-packages/privacy160-releases.json';
import {ManagedPackages} from '../managed-packages';

export async function provisionEngines(userData:string, resources:string) {
  const assets = join(resources,'bundled-engines');
  // App-only updates do not ship, install or replace Chromium binaries.
  // The existing managed-engine folder belongs to the user's installation.
  try { if (!(await lstat(assets)).isDirectory()) return; }
  catch (error) { if ((error as NodeJS.ErrnoException).code==='ENOENT') return; throw error; }
  for (const id of pinned) {
    const release = builds160.find(item => item.id === id);
    if (!release) throw Error('Motor incluído sem registro no catálogo.');
    // Recibo por versão. Uma remoção explícita na central sobrevive a atualizações.
    const receipt = join(userData,'.bundled-' + id);
    try {
      if (!(await lstat(receipt)).isFile()) throw Error('Recibo de instalação inválido.');
      continue;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const manager = new ManagedPackages(join(userData,'managed-engines'),assets,release);
    if (!(await manager.status()).installed) {
      try {
        await manager.change('install');
      } catch (error) {
        // Uma instalação concorrente pode ter concluído o rename atômico.
        if (!(await manager.status()).installed) throw error;
      }
    }
    try { await writeFile(receipt,release.sha,{flag:'wx'}); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  }
}
