import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { installRtcRelay } from '../shared/rtc-relay-runtime';
import {validateRtcRelay,type RtcRelay} from '../shared/rtc-relay';
import { installClientRectsNoise } from '../shared/client-rects-runtime';
import { installMediaDeviceLabelAlias } from '../shared/media-label-runtime';
import { randomBytes } from 'node:crypto';

async function replaceFile(path: string, text: string) {
  const temp = path + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temp, text, {encoding:'utf8',flag:'wx'});
    await rename(temp, path);
  } finally { await rm(temp, {force:true}); }
}

function missingDirectory(error:NodeJS.ErrnoException):undefined {
  if(error.code !== 'ENOENT') throw error;
  return undefined;
}

/** Called for a closed profile, before launching its browser. */
export async function prepareClientRectsExtension(folder: string, enabled = true, relay?:RtcRelay, deviceName?:string): Promise<string|undefined> {
  const rtc = validateRtcRelay(relay);
  if(deviceName!==undefined && !/^[A-Za-z0-9-]{1,15}$/.test(deviceName)) throw Error('Alias de mídia inválido.');
  const physicalFolder = process.platform === 'win32' ? await realpath(folder) : folder;
  const compact = join(folder, 'cr');
  const standard = join(folder, 'studio-client-rects');
  // Keep an existing extension's location and ID, including after a catalog move.
  let path = standard;
  if (process.platform === 'win32' && !await lstat(standard).catch(missingDirectory)) {
    const needsCompact = join(physicalFolder, 'studio-client-rects', 'r.js').length >= 260;
    const compactEntry = await lstat(compact).catch(missingDirectory);
    if (compactEntry) {
      const owned = compactEntry.isDirectory() && !compactEntry.isSymbolicLink() &&
        await readFile(join(compact,'.studio-owner'),'utf8').catch(missingDirectory) === 'client-rects-v1';
      if (owned) path = compact;
      else if (needsCompact && (enabled || rtc || deviceName)) throw Error('Client Rects: diretório compacto ocupado.');
    } else if (needsCompact) path = compact;
  }
  const existing = await lstat(path).catch(missingDirectory);
  if (!existing && !enabled && !rtc && !deviceName) return undefined;
  if (existing && (!existing.isDirectory() || existing.isSymbolicLink()))
    throw Error('Client Rects: diretório da extensão inválido.');
  if (!existing) {
    await mkdir(path);
    if(path === compact) await writeFile(join(path,'.studio-owner'),'client-rects-v1',{flag:'wx'});
  }
  // Chromium resolves unpacked content scripts to their physical Windows path.
  const file = process.platform === 'win32' && join(await realpath(path), 'client-rects.js').length >= 260
    ? 'r.js' : 'client-rects.js';
  const manifest = {
    manifest_version: 3, name: 'Meu Navegador Studio — Client Rects', version: '1.0.0',
    description: 'Redução de precisão de geometria; preserva o layout.',
    content_scripts: [{matches:['http://*/*','https://*/*'],all_frames:true,match_about_blank:true,
      run_at:'document_start',world:'MAIN',js:[file]}],
  };
  // An existing unpacked extension can persist across launches. Replace its
  // script with an inert file when the user switches back to native geometry.
  // A stable per-profile seed persists if the profile folder moves.
  let seed=0;
  if(enabled){
    const seedFile=join(path,'.studio-rects-seed');
    let stored=await readFile(seedFile,'utf8').catch(missingDirectory);
    if(stored===undefined){
      const candidate=String(randomBytes(4).readUInt32LE(0));
      try {await writeFile(seedFile,candidate,{flag:'wx',mode:0o600});stored=candidate;}
      catch(error){
        if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error;
        stored=await readFile(seedFile,'utf8');
      }
    }
    if(!/^(0|[1-9]\d{0,9})$/.test(stored)||Number(stored)>0xffffffff)
      throw Error('Client Rects: semente inválida.');
    seed=Number(stored);
  }
  const script = enabled ? ';(' + installClientRectsNoise.toString() + ')('+seed+');\n' : '// Client Rects desativado.\n';
  const rtcScript = rtc ? ';('+installRtcRelay.toString()+')('+JSON.stringify(rtc)+');' : '';
  const mediaScript=deviceName?';('+installMediaDeviceLabelAlias.toString()+')('+JSON.stringify(deviceName)+');':'';
  await replaceFile(join(path,file),script+'\n'+rtcScript+'\n'+mediaScript);
  await replaceFile(join(path,'manifest.json'),JSON.stringify(manifest));
  return path;
}
