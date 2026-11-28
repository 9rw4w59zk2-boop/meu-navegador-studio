import {app} from 'electron';
import {join} from 'node:path';
import {stat,lstat,readFile,realpath} from 'node:fs/promises';
import pinned from '../../resources/engine-packages/bundled.json';
import current from '../../resources/engine-packages/privacy160-releases.json';
import {primaryExecutable} from './primary-engine-path';
import {measurePool,poolDigest,type CatalogExpectation} from './fingerprint-pool';
import {selectEntries,type CatalogChoice,type PoolResult,type PoolHardware,type CatalogGraphics} from '../shared/fingerprint-pool';

export type CatalogReceipt={id:string;sha256:string;version:string;windowSize:string;hardware?:PoolHardware;graphics?:CatalogGraphics;native:PoolHardware;trial?:true};
const measured=new Map<string,{stamp:string;result:Promise<PoolResult>}>();
/** The 2,000-entry built-in catalog stays intact. An imported external catalog
 * is opt-in, tied to a verified manifest, and stored outside the application.
 * Only the manual one-profile selection is enabled for this unmeasured catalog.
 */
async function catalogSource(){
  const directory=join(app.getPath('userData'),'fingerprint-catalogs');
  const extra=join(directory,'dolphin-fingerprints-extended.json');
  const manifest=join(directory,'dolphin-fingerprints-extended.manifest.json');
  const [extraStat,manifestStat]=await Promise.all([lstat(extra).catch((e:NodeJS.ErrnoException)=>{
    if(e.code==='ENOENT')return undefined;throw e;
  }),lstat(manifest).catch((e:NodeJS.ErrnoException)=>{
    if(e.code==='ENOENT')return undefined;throw e;
  })]);
  if(!extraStat && !manifestStat) {
    // A packaged, read-only extended catalog can accompany the official installer.
    // A locally imported catalog, when present, always takes precedence.
    const builtIn=join(app.getAppPath(),'resources','fingerprints');
    const included=join(builtIn,'dolphin-fingerprints-extended.json');
    const includedManifest=join(builtIn,'dolphin-fingerprints-extended.manifest.json');
    const [json,metadataFile]=await Promise.all([
      lstat(included).catch((e:NodeJS.ErrnoException)=>{if(e.code==='ENOENT')return undefined;throw e;}),
      lstat(includedManifest).catch((e:NodeJS.ErrnoException)=>{if(e.code==='ENOENT')return undefined;throw e;})
    ]);
    if(json || metadataFile){
      if(!json?.isFile() || !metadataFile?.isFile() || json.isSymbolicLink() ||
         metadataFile.isSymbolicLink() || json.size>160_000_000)throw Error('Catálogo ampliado incluído incompleto.');
      const info=JSON.parse(await readFile(includedManifest,'utf8')) as Record<string,unknown>;
      if(info.schema!==1 || typeof info.sha256!=='string' ||
         !/^[a-f0-9]{64}$/.test(info.sha256) ||
         typeof info.count!=='number' || !Number.isSafeInteger(info.count) ||
         info.count<1 || info.count>20000)throw Error('Manifesto do catálogo ampliado incluído inválido.');
      return {file:included,expectation:{sha256:info.sha256,count:info.count,extended:true} as CatalogExpectation};
    }
    return {file:join(builtIn,'dolphin-fingerprints-pool.json'),expectation:undefined};
  }
  if(!extraStat || !manifestStat || !extraStat.isFile() || extraStat.isSymbolicLink() ||
     !manifestStat.isFile() || manifestStat.isSymbolicLink() || extraStat.size>160_000_000)
    throw Error('Catálogo ampliado incompleto ou inválido.');
  const metadata=JSON.parse(await readFile(manifest,'utf8')) as Record<string,unknown>;
  if(metadata.schema!==1 || typeof metadata.sha256!=='string' ||
     !/^[a-f0-9]{64}$/.test(metadata.sha256) ||
     typeof metadata.count!=='number' || !Number.isSafeInteger(metadata.count) ||
     metadata.count<1 || metadata.count>20000)
    throw Error('Manifesto do catálogo ampliado inválido.');
  return {file:extra,expectation:{sha256:metadata.sha256,count:metadata.count,extended:true} as CatalogExpectation};
}
export async function checkCatalog(key:unknown,workspace:'normal'|'advanced'='normal'){
  const primary=key==='primary';
  const release=current.find(x=>pinned.includes(x.id)&&(primary?x.id.startsWith('privacy160-'):x.id===key));
  if(!release)throw Error('Catálogo disponível apenas para os perfis do Chromium 160.0.8176.0 incluído.');
  const binary=await realpath(primary?primaryExecutable():join(app.getPath('userData'),'managed-engines',release.id,release.executable));
  const source=await catalogSource();
  const info=await stat(binary),stamp=info.size+':'+info.mtimeMs+':'+(source.expectation?.sha256??poolDigest),
    keyForMode=binary+(primary?'/primary':'/compat')+'/'+workspace,previous=measured.get(keyForMode);
  if(previous?.stamp===stamp)return previous.result;
  const result=measurePool(source.file,binary,release.version,false,primary,source.expectation);
  const entry={stamp,result};measured.set(keyForMode,entry);
  try{return await result;}catch(error){if(measured.get(keyForMode)===entry)measured.delete(keyForMode);throw error;}
}
export async function reserveReferences(key:string,choice:CatalogChoice|undefined,n:number,workspace:'normal'|'advanced'='normal'):Promise<CatalogReceipt[]>{
  if(choice===undefined||n===0)return [];
  const pool=await checkCatalog(key,workspace);
  // Existing favorites and older UI builds may have omitted the source discriminator.
  // The verified local/bundled manifest is authoritative; never reinterpret a
  // built-in catalog as expanded or accept a mismatched explicit source.
  if(pool.manualOnly && choice.source!==undefined && choice.source!=='expanded')
    throw Error('Catálogo ampliado selecionado com origem incompatível.');
  if(!pool.manualOnly && choice.mode==='manual' && choice.source==='expanded')
    throw Error('O catálogo ampliado não está ativo neste modo.');
  if(pool.manualOnly && n>(workspace==='advanced'?10:1))
    throw Error('Limite experimental: 1 Normal ou 10 Avançados por lote.');
  const normalizedChoice=pool.manualOnly && choice.source===undefined
    ? {...choice,source:'expanded' as const}:choice;
  return selectEntries(pool,normalizedChoice,n).map(id=>{
    const entry=pool.eligible.find(e=>e.id===id)!;
    return {id,sha256:pool.catalogDigest??poolDigest,version:pool.version,native:pool.native,hardware:entry.hardware,graphics:entry.graphics,windowSize:entry.windowSize,...(pool.manualOnly?{trial:true as const}:{})};
  });
}
