import {readFile,rename,unlink,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import type {Page} from 'playwright-core';

type Prefs = {'intl.charset_default':string;enable_do_not_track:boolean; 'dns_over_https.mode':string; 'dns_over_https.templates':string; 'profile.cookie_controls_mode':number; 'webkit.webprefs.fonts.sansserif.Zyyy':string};

async function preference<K extends keyof Prefs>(page:Page,key:K,value?:Prefs[K]):Promise<Prefs[K]> {
  if(page.url()!=='chrome://settings/') await page.goto('chrome://settings/');
  if(page.url()!=='chrome://settings/')throw Error('Preferências nativas indisponíveis.');
  return page.evaluate(async ({key,value})=>{
    const api=(window as unknown as {chrome:{settingsPrivate:{
      getPref(name:string):Promise<{value:unknown}>;
      setPref(name:string,value:string|boolean|number):Promise<boolean>;
    }}}).chrome.settingsPrivate;
    if(value!==undefined && !(await api.setPref(key,value)))throw Error('O Chromium recusou a alteração.');
    const pref=await api.getPref(key);
    if(typeof pref.value!==(key==='enable_do_not_track'?'boolean':key==='profile.cookie_controls_mode'?'number':'string') ||
        (value!==undefined && pref.value!==value)) throw Error('Preferência nativa não confirmada.');
    return pref.value as Prefs[K];
  },{key,value});
}

export function readCookieControls(page:Page){
  return preference(page,'profile.cookie_controls_mode');
}

async function readOriginal(path:string) {
  try{return await readFile(path,'utf8');}
  catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;return undefined;}
}

async function retain(path:string,value:string) {
  await writeFile(path+'.tmp',value);
  await rename(path+'.tmp',path);
}

// The per-profile recovery markers survive crashes during preference updates.
export async function applyDnt(page:Page,folder:string,requested:boolean|undefined) {
  const marker=join(folder,'privacy160-dnt-original');
  const original=await readOriginal(marker);
  if(original!==undefined && original!=='true' && original!=='false')throw Error('Preferência DNT anterior inválida.');
  if(original===undefined && requested===undefined)return;
  const current=await preference(page,'enable_do_not_track');
  if(original===undefined) await retain(marker,String(current));
  const target=requested??(original==='true');
  if(current!==target) await preference(page,'enable_do_not_track',target);
  if(requested===undefined)await unlink(marker);
}

export async function applyDns(page:Page,folder:string,endpoint:string|undefined) {
  const marker=join(folder,'privacy160-dns-original');
  const saved=await readOriginal(marker);
  if(saved===undefined && endpoint===undefined)return;
  const mode=await preference(page,'dns_over_https.mode');
  const templates=await preference(page,'dns_over_https.templates');
  const previous=saved===undefined?{mode,templates}:JSON.parse(saved);
  if(!previous || typeof previous.mode!=='string'|| typeof previous.templates!=='string')throw Error('Registro DNS anterior inválido.');
  if(saved===undefined) await retain(marker,JSON.stringify(previous));
  const target=endpoint===undefined?previous:{mode:'secure',templates:endpoint};
  if(templates!==target.templates)await preference(page,'dns_over_https.templates',target.templates);
  if(mode!==target.mode)await preference(page,'dns_over_https.mode',target.mode);
  if(endpoint===undefined)await unlink(marker);
  return {mode:target.mode as string,custom:!!endpoint};
}

type PresentationPrefs = Pick<Prefs,'intl.charset_default'|'profile.cookie_controls_mode'|'webkit.webprefs.fonts.sansserif.Zyyy'>;

// Capture only the two optional preferences. A user may have edited both in
// Chromium before choosing an override. Restore each original independently.
export async function applyProfilePreference<K extends keyof PresentationPrefs>(
  page:Page, folder:string, key:K, requested:Prefs[K]|undefined
) {
  const marker=join(folder,'privacy160-original-'+key);
  const saved=await readOriginal(marker);
  if(saved===undefined && requested===undefined)return;
  const current=await preference(page,key);
  const original=saved===undefined?current:JSON.parse(saved);
  if(typeof original!==typeof current || (key==='profile.cookie_controls_mode' && ![0,1,2].includes(original)))
    throw Error('Valor nativo anterior inválido.');
  if(saved===undefined)await retain(marker,JSON.stringify(original));
  const target=requested??original;
  if(current!==target)await preference(page,key,target);
  if(requested===undefined)await unlink(marker);
  return target as Prefs[K];
}
