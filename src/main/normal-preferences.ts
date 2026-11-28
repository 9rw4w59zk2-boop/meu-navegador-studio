import {open,mkdir,readFile,rename,unlink,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {randomUUID} from 'node:crypto';

export const previousFont='privacy160-original-webkit.webprefs.fonts.sansserif.Zyyy';
async function read(path:string){
  try{return await readFile(path,'utf8');}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return null;throw e;}
}
async function replace(path:string,value:string){
  const temp=path+'.'+randomUUID()+'.tmp';
  const handle=await open(temp,'wx');
  try {
    try {await handle.writeFile(value);await handle.sync();} finally {await handle.close();}
    await rename(temp,path);
  } finally {await unlink(temp).catch((err:NodeJS.ErrnoException)=>{if(err.code!=='ENOENT')throw err;});}
}

/** Chromium's own session manager handles tab URLs, back/forward history and
 * pinned tabs. Do not touch its Sessions files; request restoration before
 * spawning the browser, while its user-data directory is closed. */
export async function normalSessionRestore(folder:string):Promise<void>{
  const path=join(folder,'Default','Preferences');
  await mkdir(dirname(path),{recursive:true});
  const prefs=dictionary(JSON.parse(await read(path)??'{}'));
  const current=prefs.session;
  if(current!==undefined && (current===null || typeof current!=='object' || Array.isArray(current)))
    throw Error('Abas: preferência de sessão inválida.');
  const session=dictionary(current??{});
  // 1 = continue where the user left off (Chromium native restore).
  // This avoids resetting tabs to about:blank on every new launch.
  if(session.restore_on_startup===1)return;
  session.restore_on_startup=1;
  prefs.session=session;
  await replace(path,JSON.stringify(prefs));
}

// Called with the profile closed. Preserve the prior font or absence of its key.
// Import the previous laboratory marker if the lab already applied this preference.
export async function normalFont(folder:string,font:string|undefined,restoringForLab=false){
  const marker=join(folder,'privacy160-normal-sans.json');
  const saved=await read(marker);
  if(restoringForLab && saved===null)return;
  const legacy=join(folder,previousFont),prior=await read(legacy);
  if(saved===null && prior===null && !font)return;
  const dir=join(folder,'Default'),path=join(dir,'Preferences');
  await mkdir(dir,{recursive:true});
  const raw=await read(path);
  const prefs=JSON.parse(raw??'{}');
  let leaf=prefs;
  for(const key of ['webkit','webprefs','fonts','sansserif']){
    leaf=leaf[key]??={};
    if(typeof leaf!=='object'||Array.isArray(leaf))throw Error('Fontes: preferência de fonte inválida.');
  }
  const original=saved!==null?JSON.parse(saved):prior!==null?JSON.parse(prior):leaf.Zyyy??null;
  if(original!==null && typeof original!=='string')throw Error('Fontes: registro anterior inválido.');
  if(saved===null)await replace(marker,JSON.stringify(original));
  const next=font??original;
  if(next!==null)leaf.Zyyy=next;else delete leaf.Zyyy;
  await replace(path,JSON.stringify(prefs));
  if(prior!==null)await unlink(legacy);
  if(!font)await unlink(marker);
}


// Chromium can persist the first --accept-lang as the default for a new UUID.
// Keep the original two native preferences until the profile returns to automatic.
export async function normalLanguages(folder:string,override:boolean){
  const marker=join(folder,'privacy160-normal-languages.json');
  const saved=await read(marker);
  if(override === (saved!==null))return;
  const path=join(folder,'Default','Preferences');
  const raw=await read(path);
  if(!override && raw===null){await unlink(marker);return;}
  const prefs=JSON.parse(raw??'{}');
  const keys=['selected_languages','accept_languages'] as const;
  const intl=prefs.intl??{};
  if(typeof intl!=='object' || Array.isArray(intl))throw Error('Identidade regional: preferências de idioma inválidas.');
  if(override){
    const baseline:Record<string,string|null>={};
    for(const key of keys)baseline[key]=intl[key]??null;
    await replace(marker,JSON.stringify(baseline));
    return;
  }
  const baseline=JSON.parse(saved!);
  for(const key of keys){
    const value=baseline[key];
    if(value===null)delete intl[key];
    else if(typeof value==='string')intl[key]=value;
    else throw Error('Identidade regional: registro de idioma inválido.');
  }
  prefs.intl=intl;
  await replace(path,JSON.stringify(prefs));
  await unlink(marker);
}

type JsonMap=Record<string,unknown>;
function dictionary(value:unknown):JsonMap {
  if(value===null || typeof value!=='object' || Array.isArray(value))throw Error('Preferências locais inválidas.');
  return value as JsonMap;
}

// Chromium is closed. Journal only the owned keys before replacing its JSON file.
// The journal survives interruption and can be replayed on the next launch.
async function overrideGroup(path:string,marker:string,section:string[],keys:string[],values?:JsonMap,check?:(root:JsonMap)=>void){
  const earlier=await read(marker);
  if(earlier===null && !values)return;
  const prefs=dictionary(JSON.parse(await read(path)??'{}'));
  check?.(prefs);
  let group=prefs;
  for(const key of section)group=dictionary(group[key]??={});
  const previous=earlier===null?Object.fromEntries(keys.filter(k=>Object.hasOwn(group,k)).map(k=>[k,group[k]])):dictionary(JSON.parse(earlier));
  if(earlier===null){
    await mkdir(dirname(marker),{recursive:true});
    await replace(marker,JSON.stringify(previous));
  }
  const next=values??previous;
  for(const key of keys){
    if(Object.hasOwn(next,key))group[key]=next[key];
    else delete group[key];
  }
  await mkdir(dirname(path),{recursive:true});
  await replace(path,JSON.stringify(prefs));
  if(!values)await unlink(marker);
}

// Chromium uses ISO 15924 keys for per-script generic font preferences.
export async function applyScriptFonts(folder:string,enabled:boolean){
  const fonts={Hans:'Microsoft YaHei',Jpan:'Yu Gothic',Hang:'Malgun Gothic',Deva:'Nirmala UI'};
  await overrideGroup(join(folder,'Default','Preferences'),join(folder,'privacy160-script-fonts.json'),
    ['webkit','webprefs','fonts','sansserif'],Object.keys(fonts),enabled?fonts:undefined);
}

// Migrate the laboratory recovery record before modifying either Chromium file.
async function adoptBaseline(folder:string,legacy:string,journal:string,convert:(value:unknown)=>JsonMap){
  const source=join(folder,legacy),raw=await read(source);
  if(raw===null)return;
  const marker=join(folder,journal);
  if(await read(marker)===null)await replace(marker,JSON.stringify(convert(JSON.parse(raw))));
  await unlink(source);
}

export async function trackingPreferences(folder:string,dnt:boolean|undefined,blockCookies:boolean){
  const path=join(folder,'Default','Preferences');
  const dntJournal='studio-tracking-dnt.json',cookieJournal='studio-tracking-cookies.json';
  await adoptBaseline(folder,'privacy160-dnt-original',dntJournal,value=>{
    if(typeof value!=='boolean')throw Error('Preferência DNT anterior inválida.');
    return {enable_do_not_track:value};
  });
  await adoptBaseline(folder,'privacy160-original-profile.cookie_controls_mode',cookieJournal,value=>{
    if(typeof value!=='number'||![0,1,2].includes(value))throw Error('Preferência de cookies anterior inválida.');
    return {cookie_controls_mode:value};
  });
  await overrideGroup(path,join(folder,dntJournal),[],['enable_do_not_track'],
    dnt===undefined?undefined:{enable_do_not_track:dnt});
  await overrideGroup(path,join(folder,cookieJournal),['profile'],['cookie_controls_mode'],
    blockCookies?{cookie_controls_mode:1}:undefined);
}

// Chromium's Local Network Access permissions cover requests from websites to
// more-private address spaces. They do not change OS ports or proxy transport.
export async function localNetworkPermissions(folder:string,blocked:boolean){
  const keys=['local_network_access','local_network','loopback_network'];
  if(blocked)await mkdir(folder,{recursive:true});
  await overrideGroup(join(folder,'Default','Preferences'),join(folder,'studio-local-network.json'),
    ['profile','default_content_setting_values'],keys,blocked?Object.fromEntries(keys.map(k=>[k,2])):undefined,prefs=>{
      if(!blocked)return;
      const exceptions=dictionary(dictionary(dictionary(prefs.profile??{}).content_settings??{}).exceptions??{});
      for(const key of keys)
        if(Object.values(dictionary(exceptions[key]??{})).some(rule=>dictionary(rule).setting!==2))
          throw Error('Revise as permissões por site para rede local antes de ativar o bloqueio.');
    });
}

export async function normalNetworkPreferences(folder:string,dns?:string,geo?:'ask'|'allow'|'block',encoding?:'UTF-8'|'windows-1252',origins?:string[]){
  if(geo==='allow'&&!origins?.length)throw Error('Localização: a concessão global exige Laboratório.');
  await adoptBaseline(folder,'privacy160-dns-original','privacy160-normal-dns.json',value=>{
    const prior=dictionary(value);
    if(typeof prior.mode!=='string'||typeof prior.templates!=='string')throw Error('Abertura normal: registro DNS anterior inválido.');
    return {mode:prior.mode,templates:prior.templates};
  });
  await adoptBaseline(folder,'privacy160-original-intl.charset_default','privacy160-normal-charset.json',value=>{
    if(typeof value!=='string')throw Error('Abertura normal: registro de codificação anterior inválido.');
    return {charset_default:value};
  });
  await overrideGroup(join(folder,'Local State'),join(folder,'privacy160-normal-dns.json'),['dns_over_https'],
    ['mode','templates'],dns?{mode:'secure',templates:dns}:undefined);
  await overrideGroup(join(folder,'Default','Preferences'),join(folder,'privacy160-normal-charset.json'),
    ['intl'],['charset_default'],encoding?{charset_default:encoding}:undefined);
  await nativeLocationGrants(folder,geo==='allow'?origins??[]:[]);
  const value=geo && {allow:3,block:2,ask:3}[geo];
  await overrideGroup(join(folder,'Default','Preferences'),join(folder,'privacy160-normal-location.json'),
    ['profile','default_content_setting_values'],['geolocation','geolocation_with_options'],
    value?{geolocation:value,geolocation_with_options:{approximate:value,precise:value}}:undefined,prefs=>{
      if(geo!=='block')return;
      const exceptions=dictionary(dictionary(dictionary(prefs.profile??{}).content_settings??{}).exceptions??{});
      for(const key of ['geolocation','geolocation_with_options']){
        for(const rule of Object.values(dictionary(exceptions[key]??{}))){
          const setting=dictionary(rule).setting;
          if(setting!==2 && !(typeof setting==='object' && setting && dictionary(setting).precise===2 && dictionary(setting).approximate===2))
            throw Error('Localização: revise as exceções deste perfil no Chromium antes de aplicar Bloquear.');
        }
      }
    });
}


async function nativeLocationGrants(folder:string,origins:string[]){
  const keys=origins.map(origin=>{
    const url=new URL(origin);
    if(url.protocol!=='https:'||url.origin!==origin||url.hostname.includes('*'))throw Error('Localização: origem HTTPS inválida.');
    return 'https://'+url.hostname+':'+(url.port||443)+',*';
  });
  const marker=join(folder,'privacy160-site-consent.json'),raw=await read(marker);
  if(!keys.length&&!raw)return;
  const owned=dictionary(JSON.parse(raw??'{}'));
  const path=join(folder,'Default','Preferences'),prefs=dictionary(JSON.parse(await read(path)??'{}'));
  let group=prefs;
  for(const k of ['profile','content_settings','exceptions'])group=dictionary(group[k]??={});
  const types=['geolocation','geolocation_with_options'];
  const grants:JsonMap={geolocation:{setting:1},geolocation_with_options:{setting:{approximate:1,precise:1}}};
  const removed=Object.keys(owned).filter(key=>!keys.includes(key));
  const added=keys.filter(key=>!Object.hasOwn(owned,key)||dictionary(owned[key]).pending===true);
  if(!added.length&&!removed.length)return;
  for(const key of added)owned[key]??={pending:true};
  for(const type of types){
    const rules=dictionary(group[type]??={});
    for(const key of added){
      const previous=dictionary(owned[key]);
      if(!Object.hasOwn(previous,type))previous[type]=rules[key]??null;
      rules[key]=grants[type];
    }
    for(const key of removed){
      const current=rules[key] as JsonMap|undefined;
      if(!current||JSON.stringify(current.setting)!==JSON.stringify(dictionary(grants[type]).setting))continue;
      const old=dictionary(owned[key])[type];
      if(old==null)delete rules[key];else rules[key]=old;
    }
  }
  await mkdir(dirname(path),{recursive:true});
  await replace(marker,JSON.stringify(owned));
  await replace(path,JSON.stringify(prefs));
  for(const key of removed)delete owned[key];
  for(const key of added)delete dictionary(owned[key]).pending;
  await replace(marker,JSON.stringify(owned));
}
