// Importador opt-in. Nunca altera o catálogo legado nem dados de perfis.
import {createHash,randomUUID} from 'node:crypto';
import {readFile,mkdir,lstat,rename,writeFile,rm} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';

export async function installConvertedCatalog(catalogFile,claudeManifest,destination){
  const [bytes,source]=await Promise.all([readFile(catalogFile),readFile(claudeManifest,'utf8')]);
  if(bytes.length>160_000_000)throw Error('Catálogo acima de 160 MB.');
  const upstream=JSON.parse(source);
  const row=upstream.outputs?.['catalogo-studio.json'];
  const digest=createHash('sha256').update(bytes).digest('hex');
  if(!row || row.sha256!==digest || row.bytes!==bytes.length)
    throw Error('SHA-256 ou tamanho do catálogo diferente do manifesto do Claude.');
  const parsed=JSON.parse(bytes.toString('utf8'));
  const list=parsed.fingerprints;
  if(!Array.isArray(list)||list.length<1||list.length>20000)
    throw Error('Catálogo ampliado incompleto.');
  const count=upstream.inputs?.reduce((n,item)=>n+(item.records??0),0);
  if(count!==list.length)throw Error('Contagem de registros divergente do manifesto.');
  const ids=new Set();
  for(let i=0;i<list.length;i++){
    const row=list[i];
    if(!row || typeof row!=='object' || Array.isArray(row) ||
       !/^dolphin-\d{4,5}$/.test(row.studioId) || ids.has(row.studioId))
      throw Error('Identificador duplicado ou inválido na linha '+(i+1));
    if(row.studioId!=='dolphin-'+String(i+1).padStart(4,'0'))
      throw Error('Ordem do catálogo mudou na linha '+(i+1));
    ids.add(row.studioId);
  }
  const folder=join(resolve(destination),'fingerprint-catalogs');
  await mkdir(folder,{recursive:true});
  const out=join(folder,'dolphin-fingerprints-extended.json');
  const meta=join(folder,'dolphin-fingerprints-extended.manifest.json');
  const previous=await lstat(out).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
  if(previous){
    if(!previous.isFile()||previous.isSymbolicLink())throw Error('Destino do catálogo é inválido.');
    const current=createHash('sha256').update(await readFile(out)).digest('hex');
    if(current!==digest)throw Error('Já existe outro catálogo. Preserve-o antes de substituí-lo.');
  }
  const temporary=join(folder,'.'+randomUUID()+'.json.tmp');
  const tmpMeta=join(folder,'.'+randomUUID()+'.manifest.tmp');
  try{
    if(!previous){await writeFile(temporary,bytes,{flag:'wx'});await rename(temporary,out);}
    await writeFile(tmpMeta,JSON.stringify({schema:1,sha256:digest,count:list.length,source:'Claude export'}),{flag:'wx'});
    await rename(tmpMeta,meta);
  }finally{await rm(temporary,{force:true});await rm(tmpMeta,{force:true});}
  return {sha256:digest,count:list.length,path:out,manifest:meta};
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [catalog,manifest,destination]=process.argv.slice(2);
 if(!catalog||!manifest||!destination){
   console.error('Uso: node scripts/importar-catalogo-dolphin.mjs catalogo-studio.json manifesto.json DIRETORIO_USERDATA_DE_TESTE');
   process.exitCode=2;
 }else installConvertedCatalog(catalog,manifest,destination).then(x=>console.log(JSON.stringify(x,null,2)),
  e=>{console.error(e.message);process.exitCode=1;});
}
