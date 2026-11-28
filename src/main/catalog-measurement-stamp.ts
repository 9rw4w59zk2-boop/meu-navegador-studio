import {stat} from 'node:fs/promises';
import {dirname,join} from 'node:path';

/**
 * File metadata fingerprint of the measured engine and catalog.
 * Chromium's chrome.exe may remain byte-identical when content.dll or v8.dll
 * is rebuilt; an executable-only cache key is therefore insufficient.
 * Missing optional DLLs are represented explicitly for portable layouts.
 */
export async function catalogMeasurementStamp(binary:string,catalog:string,manifestDigest:string):Promise<string>{
  const paths=[binary,join(dirname(binary),'content.dll'),join(dirname(binary),'v8.dll'),catalog];
  const attributes=await Promise.all(paths.map(async path=>{
    try{
      const file=await stat(path);
      if(!file.isFile())throw Error('Não é um arquivo: '+path);
      return [path,file.size,file.mtimeMs,file.ctimeMs].join(':');
    }catch(error){
      if((error as NodeJS.ErrnoException).code==='ENOENT' && path!==binary && path!==catalog)return path+':absent';
      throw error;
    }
  }));
  return JSON.stringify([manifestDigest,...attributes]);
}
