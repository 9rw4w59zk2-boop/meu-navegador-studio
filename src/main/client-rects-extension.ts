import { randomUUID } from 'node:crypto';
// Public SPKI identity only (no private key). Stable extension ID across
// profile paths, machine names and Windows drive changes.
const studioPublicKey='MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA100S0s+VckleScctQMNwawZUaHHUMMm872I8UXuXWGu7kbm+L9ckWIe5b0Eocf0+eG2Y4ZihZh3mOrynmSjLwz/FfLhSI2F+nuHqRNe2Qtbbe1xO8BbCewgBB8aWU+h12aBlW9Yn9XJ5ZtuyY6+Dm5LWaTDIgTLxGXTh3AOUgh2VcsrHrEOJWAGZgeAZcEBxaDtNPtx2Ls1ztmozrSMqyDKwrAWXQezoKFZWzxQf3800d+ybWkcQgpavccsfI/UZ523o0uNOeBOxRHw5z2FzM7K53A+Eu49poQJEd4S171NoNaNGPo6W+LyLHjIE7gj9T1iXnZbyGG7nNIjMA1b3/wIDAQAB';
const studioBadgeId='aebccjlpghoceiennnmanjgffloldncp';
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { installRtcRelay } from '../shared/rtc-relay-runtime';
import {validateRtcRelay,type RtcRelay} from '../shared/rtc-relay';
import { installClientRectsNoise } from '../shared/client-rects-runtime';
import { installMediaDeviceLabelAlias } from '../shared/media-label-runtime';
import { randomBytes } from 'node:crypto';

/** Pin only Studio's action in this Chromium user-data directory. Never
 * edit the OS registry, enterprise policies, or other Chrome profiles. */
async function pinStudioBadge(folder:string,extensionPath:string,profileName:string){
  // Manifest "key" determines this ID. Never guess from a Windows path.
  const id=studioBadgeId;
  void extensionPath;
  const dir=join(folder,'Default');
  await mkdir(dir,{recursive:true});
  const prefsPath=join(dir,'Preferences');
  let source='{}';
  try{source=await readFile(prefsPath,'utf8');}
  catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
  const prefs=JSON.parse(source) as Record<string,unknown>;
  if(!prefs||typeof prefs!=='object'||Array.isArray(prefs))throw Error('Perfil: preferências do Chromium inválidas.');
  const ext=(prefs.extensions??={}) as Record<string,unknown>;
  if(!ext||typeof ext!=='object'||Array.isArray(ext))throw Error('Perfil: extensões inválidas.');
  const pinned=(ext.pinned_extensions??=[]) as unknown;
  if(!Array.isArray(pinned)||!pinned.every(x=>typeof x==='string'))throw Error('Perfil: lista de extensões fixadas inválida.');
  if(!pinned.includes(id))pinned.push(id);
  // Chrome's native avatar/profile menu uses its own profile name as well.
  // Keep the identity specific to this user-data directory.
  const profile=(prefs.profile??={}) as Record<string,unknown>;
  if(!profile||typeof profile!=='object'||Array.isArray(profile))throw Error('Perfil: identificação nativa inválida.');
  profile.name=profileName;
  profile.using_default_name=false;
  await replaceFile(prefsPath,JSON.stringify(prefs));
  const statePath=join(folder,'Local State');
  let localState:string|undefined;
  try{localState=await readFile(statePath,'utf8');}
  catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
  if(localState!==undefined){
    const data=JSON.parse(localState) as Record<string,unknown>;
    const profiles=data.profile as Record<string,unknown>|undefined;
    const cache=profiles?.info_cache as Record<string,unknown>|undefined;
    const current=cache?.Default as Record<string,unknown>|undefined;
    if(current&&typeof current==='object'&&!Array.isArray(current)){
      current.name=profileName;
      current.is_using_default_name=false;
      await replaceFile(statePath,JSON.stringify(data));
    }
  }
}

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
export async function prepareClientRectsExtension(folder: string, enabled = true, relay?:RtcRelay, deviceName?:string, profileName?:string): Promise<string|undefined> {
  const rtc = validateRtcRelay(relay);
  if(deviceName!==undefined && !/^[A-Za-z0-9-]{1,15}$/.test(deviceName)) throw Error('Alias de mídia inválido.');
  if(profileName!==undefined && (!profileName.trim() || profileName.length>120 || /[\x00-\x1f\x7f]/.test(profileName)))throw Error('Nome do perfil inválido para a identificação.');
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
      else if (needsCompact && (enabled || rtc || deviceName || profileName)) throw Error('Client Rects: diretório compacto ocupado.');
    } else if (needsCompact) path = compact;
  }
  const existing = await lstat(path).catch(missingDirectory);
  if (!existing && !enabled && !rtc && !deviceName && !profileName) return undefined;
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
    manifest_version: 3, name: 'Meu Navegador Studio — Identificação', version: '1.0.0',
    key:studioPublicKey,
    description: 'Identifica o perfil no Chromium e preserva as opções locais de privacidade.',
    content_scripts: [{matches:['http://*/*','https://*/*'],all_frames:true,match_about_blank:true,
      run_at:'document_start',world:'MAIN',js:[file]}],
    ...(profileName?{
      action:{default_title:'Perfil: '+profileName,default_popup:'profile.html'},
      background:{service_worker:'profile-badge.js'}
    }:{})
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
  if(profileName){
    const safe=profileName.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
    const popup='<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:14px system-ui;background:#202132;color:#f6f5ff;min-width:230px;max-width:360px;margin:0;padding:18px}small{color:#a6a6be}strong{display:block;overflow-wrap:anywhere;font-size:17px;margin-top:6px}</style></head><body><small>Meu Navegador Studio · Perfil atual</small><strong>'+safe+'</strong></body></html>';
    await replaceFile(join(path,'profile.html'),popup);
    // A small always-visible badge is possible only after the extension is
    // pinned by the user; Chrome does not permit force-pinning toolbar actions.
    const chars=Array.from(profileName.trim()).slice(0,3).join('').toUpperCase();
    const badge='chrome.action.setBadgeBackgroundColor({color:"#705cce"});chrome.action.setBadgeText({text:'+JSON.stringify(chars)+'});';
    await replaceFile(join(path,'profile-badge.js'),badge);
    await pinStudioBadge(folder,path,profileName);
  }
  await replaceFile(join(path,'manifest.json'),JSON.stringify(manifest));
  return path;
}
