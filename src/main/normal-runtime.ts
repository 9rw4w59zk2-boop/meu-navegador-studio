import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readFile,stat} from 'node:fs/promises';
import {dirname,join} from 'node:path';

async function sha(path:string){
  const hash=createHash('sha256');
  for await(const chunk of createReadStream(path))hash.update(chunk);
  return hash.digest('hex');
}
let verified='';
export async function normalLayoutBinary(original:string,extendedReadback=false,realMetadata=false){
  const base=join(dirname(original),'../Privacy160-normal');
  let folder=base;
  if(extendedReadback){
    // Prefer the combined module whenever it is installed; failures other than
    // an absent optional build must not silently select a different runtime.
    const present=async(suffix:string)=>{
      try{return (await stat(base+suffix)).isDirectory();}
      catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;return false;}
    };
    if(await present('-clipped'))folder=base+'-clipped';
    else if(realMetadata)folder=base+'-metadata';
    else if(await present('-rg'))folder=base+'-rg';
  }else if(realMetadata)folder=base+'-metadata';
  const binary=join(folder,'chrome.exe');
  try{
    const record=JSON.parse(await readFile(join(folder,'normal-layout-region.json'),'utf8'));
    if(record.version!==1)throw Error();
    const files=[join(folder,'blink_core.dll'),join(dirname(original),'blink_core.dll'),binary,original,join(folder,'blink_modules.dll')];
    const stamps=await Promise.all(files.map(file=>stat(file,{bigint:true})));
    const key=JSON.stringify(record)+stamps.map(s=>[s.ino,s.size,s.mtimeNs].join(':')).join('/');
    if(key!==verified){
      const [core,baseDigest,exe,control,modules]=await Promise.all(files.map(sha));
      // Recovery point and rendering evidence: evidencias/webgl-integridade-a5ffcdd.
      const expected=folder===base+'-clipped'?'9da2aaf57247ba9361363bea7a08fec8d90045755afb359ab11fea9d900ca103':realMetadata?'01dd260c304433adae61b3ec8619c61de2db36f801b84e61199597c22659afa4':folder===base?'6afe10282f8770b7f0e64450d963ae00ee8f00686419abea72721adf98763871':
        '570ead9df4d6adfe5a171bf81383e7a05a6908109268ef08a993819a15e02b3d';
      if(modules!==expected)throw Error();
      if(core!==record.blink || baseDigest!==record.baseline || exe!==control)throw Error();
      verified=key;
    }
    return binary;
  }catch{throw Error('Abertura normal: o componente de região e tela não corresponde ao Chromium 160 instalado.');}
}
