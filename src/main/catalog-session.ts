import {app} from 'electron';
import {join} from 'node:path';
import {stat,realpath} from 'node:fs/promises';
import pinned from '../../resources/engine-packages/bundled.json';
import current from '../../resources/engine-packages/privacy160-releases.json';
import {primaryExecutable} from './primary-engine-path';
import {measurePool,poolDigest} from './fingerprint-pool';
import {selectEntries,type CatalogChoice,type PoolResult,type PoolHardware,type CatalogGraphics} from '../shared/fingerprint-pool';

export type CatalogReceipt={id:string;sha256:string;version:string;windowSize:string;hardware?:PoolHardware;graphics?:CatalogGraphics;native:PoolHardware};
const measured=new Map<string,{stamp:string;result:Promise<PoolResult>}>();
export async function checkCatalog(key:unknown){
  const primary=key==='primary';
  const release=current.find(x=>pinned.includes(x.id)&&(primary?x.id.startsWith('privacy160-'):x.id===key));
  if(!release)throw Error('Catálogo disponível apenas para os perfis do Chromium 160.0.8176.0 incluído.');
  const binary=await realpath(primary?primaryExecutable():join(app.getPath('userData'),'managed-engines',release.id,release.executable));
  const info=await stat(binary),stamp=info.size+':'+info.mtimeMs,keyForMode=binary+(primary?'/primary':'/compat'),previous=measured.get(keyForMode);
  if(previous?.stamp===stamp)return previous.result;
  const result=measurePool(join(app.getAppPath(),'resources/fingerprints/dolphin-fingerprints-pool.json'),binary,release.version,false,primary);
  const entry={stamp,result};measured.set(keyForMode,entry);
  try{return await result;}catch(error){if(measured.get(keyForMode)===entry)measured.delete(keyForMode);throw error;}
}
export async function reserveReferences(key:string,choice:CatalogChoice|undefined,n:number):Promise<CatalogReceipt[]>{
  if(choice===undefined||n===0)return [];
  const pool=await checkCatalog(key);
  return selectEntries(pool,choice,n).map(id=>{
    const entry=pool.eligible.find(e=>e.id===id)!;
    return {id,sha256:poolDigest,version:pool.version,native:pool.native,hardware:entry.hardware,graphics:entry.graphics,windowSize:entry.windowSize};
  });
}
