import {open} from 'node:fs/promises';
import {basename} from 'node:path';
import {maxManifestBytes,reviewManifest,type ExtensionReview} from '../shared/extension-review';
export async function readExtensionManifest(path:string):Promise<ExtensionReview>{
 if(basename(path).toLowerCase()!=='manifest.json')throw Error('Selecione o manifesto da extensão.');
 const fd=await open(path,'r');
 try{
  const before=await fd.stat({bigint:true});if(!before.isFile()||before.size<1n||before.size>BigInt(maxManifestBytes))throw Error('Manifesto fora do limite.');
  const data=Buffer.alloc(Number(before.size)+1);let offset=0;
  while(offset<data.length){const {bytesRead}=await fd.read(data,offset,data.length-offset,offset);if(!bytesRead)break;offset+=bytesRead;}
  const after=await fd.stat({bigint:true});if(BigInt(offset)!==before.size||after.size!==before.size||after.mtimeNs!==before.mtimeNs||after.ctimeNs!==before.ctimeNs)throw Error('Manifesto alterado durante a leitura.');
  const raw=new TextDecoder('utf-8',{fatal:true}).decode(data.subarray(0,offset));
  return reviewManifest(JSON.parse(raw));
 }finally{await fd.close();}
}
