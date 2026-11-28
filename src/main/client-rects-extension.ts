import { randomUUID } from 'node:crypto';
import { lstat, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { installClientRectsNoise } from '../shared/client-rects-runtime';

async function replaceFile(path: string, text: string) {
  const temp = path + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temp, text, {encoding:'utf8',flag:'wx'});
    await rename(temp, path);
  } finally { await rm(temp, {force:true}); }
}

/** Called for a closed profile, before launching its browser. */
export async function prepareClientRectsExtension(folder: string, enabled = true): Promise<string|undefined> {
  const path = join(folder, 'studio-client-rects');
  const existing = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
  if (!existing && !enabled) return undefined;
  if (existing && (!existing.isDirectory() || existing.isSymbolicLink()))
    throw Error('Client Rects: diretório da extensão inválido.');
  if (!existing) await mkdir(path);
  const manifest = {
    manifest_version: 3, name: 'Meu Navegador Studio — Client Rects', version: '1.0.0',
    description: 'Redução de precisão de geometria; preserva o layout.',
    content_scripts: [{matches:['http://*/*','https://*/*'],all_frames:true,match_about_blank:true,
      run_at:'document_start',world:'MAIN',js:['client-rects.js']}],
  };
  // An existing unpacked extension can persist across launches. Replace its
  // script with an inert file when the user switches back to native geometry.
  const script = enabled ? ';(' + installClientRectsNoise.toString() + ')();\n' : '// Client Rects desativado.\n';
  await replaceFile(join(path,'client-rects.js'),script);
  await replaceFile(join(path,'manifest.json'),JSON.stringify(manifest));
  return path;
}
