import {encodeCookies,decodeCookies} from './cookie-formats';
import type {CookieFormat} from '../shared/profiles';
import {createHmac,randomBytes} from 'node:crypto';
import {safeStorage} from 'electron';
import {open,unlink,stat} from 'node:fs/promises';
import type {BrowserContext} from 'playwright-core';

async function openStore(ctx:BrowserContext) {
  const session=await ctx.browser()!.newBrowserCDPSession();
  return {session, read:async()=>(await session.send('Storage.getCookies')).cookies};
}
type Cookie=Awaited<ReturnType<Awaited<ReturnType<typeof openStore>>['read']>>[number];
const limit=16*1024*1024;
const fields=['name','value','domain','path','expires','httpOnly','secure','sameSite','priority','sourceScheme','sourcePort','partitionKey'] as const;

// Portable across restarts of this UUID only. Protected and opaque records
// remain under Chromium’s control. Temporary records use a separate archive.
function transferablePartition(key:Cookie['partitionKey']) {
  if(key===undefined)return true;
  if(!key || typeof key.topLevelSite!=='string' || typeof key.hasCrossSiteAncestor!=='boolean')return false;
  try{const u=new URL(key.topLevelSite);return u.protocol==='https:' && u.origin===key.topLevelSite;}
  catch{return false;}
}
type Scope = 'persistent'|'session';
function eligible(cookie:Cookie,scope:Scope='persistent') {
  return typeof cookie.name==='string' && typeof cookie.value==='string' &&
    typeof cookie.domain==='string' && typeof cookie.path==='string' &&
    cookie.httpOnly===false && cookie.secure===true && transferablePartition(cookie.partitionKey) && !cookie.partitionKeyOpaque &&
    (scope==='session' ? cookie.expires===-1 : Number.isFinite(cookie.expires) && cookie.expires>Date.now()/1000) &&
    (cookie.sameSite===undefined || ['Strict','Lax','None'].includes(cookie.sameSite));
}
function key(cookie:Cookie) {return JSON.stringify([cookie.domain,cookie.path,cookie.name,cookie.partitionKey?.topLevelSite,cookie.partitionKey?.hasCrossSiteAncestor]);}

// Bind an edit to this manager, UUID and version of the cookie. Listing returns
// only the site, path and name. A changed value or expiry invalidates the token.
const editKey=randomBytes(32);
function revision(id:string,c:Cookie) {
  return createHmac('sha256',editKey).update(JSON.stringify([id,...fields.map(f=>c[f])])).digest('hex');
}
export async function editableCookies(ctx:BrowserContext,id:string,scope:Scope='persistent') {
  const store=await openStore(ctx);
  try {
    return (await store.read()).filter(c=>eligible(c,scope)).map(c=>({token:revision(id,c),domain:c.domain,path:c.path,name:c.name,...(c.partitionKey?{partition:c.partitionKey.topLevelSite,crossSite:c.partitionKey.hasCrossSiteAncestor}:{})}));
  } finally {await store.session.detach();}
}
function parameters(c:Cookie,value:string) {
  const {name,path,expires,httpOnly,secure,sameSite,priority,sourceScheme,sourcePort}=c;
  return {name,value,path,...(expires===-1?{}:{expires}),httpOnly,secure,sameSite,priority,sourceScheme,sourcePort,partitionKey:c.partitionKey,
    url:'https://'+c.domain.replace(/^\./,'')+'/',domain:c.domain.startsWith('.')?c.domain:undefined};
}
export async function changeCookie(ctx:BrowserContext,id:string,token:string,value:string,scope:Scope='persistent') {
  const store=await openStore(ctx);
  try {
    const original=(await store.read()).find(c=>eligible(c,scope) && revision(id,c)===token);
    if(!original)throw Error('Cookie alterado, expirado ou de outro perfil. Atualize a lista.');
    if(Buffer.byteLength(original.name)+Buffer.byteLength(value)>4096)throw Error('O nome e o valor excedem o tamanho permitido.');
    const expected={...original,value};
    try {await store.session.send('Storage.setCookies',{cookies:[parameters(original,value)]});}
    catch {throw Error('O Chromium recusou o novo valor.');}
    const confirmed=(await store.read()).some(c=>eligible(c,scope) && revision(id,c)===revision(id,expected));
    if(!confirmed)throw Error('O Chromium não confirmou o valor e os atributos. Atualize a lista.');
  } finally {await store.session.detach();}
}

export async function removeCookie(ctx:BrowserContext,id:string,token:string,scope:Scope) {
  const store=await openStore(ctx);
  try{
    const c=(await store.read()).find(item=>eligible(item,scope) && revision(id,item)===token);
    if(!c)throw Error('Cookie alterado, expirado ou de outro perfil. Atualize a lista.');
    // Expire the precise cookie tuple. Omitting the partition filter on
    // Network.deleteCookies could also match cookies from other top-level sites.
    await store.session.send('Storage.setCookies',{cookies:[{...parameters(c,''),expires:1}]});
    if((await store.read()).some(item=>key(item)===key(c)))throw Error('O Chromium não confirmou a exclusão.');
  }finally{await store.session.detach();}
}

export async function cookieArchive(ctx:BrowserContext,id:string,path:string,action:'export'|'import',scope:Scope='persistent',format:CookieFormat='protected') {
  if(format!=='protected' && scope==='session')throw Error('Cookies temporários exigem backup protegido.');
  if(format==='protected' && !await safeStorage.isAsyncEncryptionAvailable())throw Error('Proteção do Windows indisponível.');
  const store=await openStore(ctx);
  try {return await transfer(store,id,path,action,scope,format);}
  finally{await store.session.detach();}
}

async function transfer(store:Awaited<ReturnType<typeof openStore>>,id:string,path:string,action:'export'|'import',scope:Scope,format:CookieFormat){
  const current=await store.read();
  if(action==='export'){
    const cookies=current.filter(c=>eligible(c,scope)).map(c=>Object.fromEntries(fields.map(field=>[field,c[field]])));
    const portable=format==='protected'?null:encodeCookies(cookies,format);
    const sealed=portable?.data??await safeStorage.encryptStringAsync(JSON.stringify({format:scope==='session'?'privacy160-session-1':'privacy160-cookies-2',id,cookies}));
    if(sealed.length>limit)throw Error('O arquivo excede 16 MiB.');
    const file=await open(path,'wx').catch(()=>{throw Error('Escolha um nome de arquivo novo.');});
    const original=await file.stat({bigint:true});
    try{await file.writeFile(sealed);await file.sync();}
    catch(error){
      await file.close();
      const remaining=await stat(path,{bigint:true}).catch(()=>undefined);
      if(remaining && remaining.dev===original.dev && remaining.ino===original.ino)await unlink(path);
      throw error;
    }
    await file.close();
    const count=cookies.length-(portable?.skipped??0);
    return {count,skipped:current.length-count};
  }
  const file=await open(path,'r');
  let data;
  try{
    const size=(await file.stat()).size;
    if(size>limit || size===0)throw Error();
    const input=Buffer.alloc(size);
    let pos=0;
    while(pos<size){const read=await file.read(input,pos,size-pos,pos);if(!read.bytesRead)throw Error();pos+=read.bytesRead;}
    data=format==='protected'?JSON.parse((await safeStorage.decryptStringAsync(input)).result)
      :{id,format:'privacy160-cookies-2',cookies:decodeCookies(input,format)};
  }catch{throw Error('Arquivo inválido ou protegido por outra conta.');}
  finally{await file.close();}
  const formats=scope==='session'?['privacy160-session-1']:['privacy160-cookies-1','privacy160-cookies-2'];
  if(!formats.includes(data?.format) || data.id!==id || !Array.isArray(data.cookies))
    throw Error('Arquivo incompatível com o UUID ou o tipo de cookies selecionado.');
  const occupied=new Set((scope==='session' ? await store.read() : current).map(key));
  const additions:Cookie[]=[];
  for(const c of data.cookies) {
    if(!c || typeof c!=='object' || Object.keys(c).some(f=>!fields.includes(f as typeof fields[number])))
      throw Error('Registro de cookie inválido.');
    if(!eligible(c,scope) || occupied.has(key(c)))continue;
    if(format!=='protected'){
      const host=c.domain.replace(/^\./,'');
      let normalized='';
      try{normalized=new URL('https://'+host+'/').hostname;}catch{throw Error('Domínio de cookie inválido.');}
      if(!host || normalized!==host || !c.path.startsWith('/') || /[\x00-\x1f\x7f]/.test(c.path+c.name+c.value) ||
         !c.name || c.name.includes(';') || c.name.includes('=') || c.value.includes(';') ||
         (c.priority!==undefined && !['Low','Medium','High'].includes(c.priority)) ||
         (c.sourceScheme!==undefined && !['Secure','Unset'].includes(c.sourceScheme)) ||
         (c.sourcePort!==undefined && !(Number.isInteger(c.sourcePort) && (c.sourcePort===-1 || (c.sourcePort>0 && c.sourcePort<=65535)))))
        throw Error('Atributos de cookie incompatíveis.');
    }
    occupied.add(key(c));additions.push(c);
  }
  try{
    if(additions.length)await store.session.send('Storage.setCookies',{cookies:additions.map(c=>parameters(c,c.value))});
    const restored=new Map((await store.read()).filter(c=>eligible(c,scope)).map(c=>[key(c),c]));
    if(additions.some(c=>{const match=restored.get(key(c));return !match || fields.some(f=>f==='partitionKey'?key(match)!==key(c):(format==='protected'||c[f]!==undefined) && match[f]!==c[f]);}))throw Error();
  }catch{throw Error('Restauração incompleta. Os cookies existentes têm prioridade.');}
  return {count:additions.length,skipped:data.cookies.length-additions.length};
}
