import {createHash,randomUUID} from 'node:crypto';
import {createReadStream,constants} from 'node:fs';
import {copyFile,lstat,mkdir,readdir,readFile,realpath,rename,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';

const previousReleases = new Map([
  ['chrome-testing-159.0.8154.33','159.0.8154.33'],
  ['privacy159-159.0.8154.33-6e48b77edf63f242','159.0.8154.33'],
  ['privacy159-159.0.8154.33-b4bc6c1db7ebbde4','159.0.8154.33'],
  ['privacy160-160.0.8176.0-60018c4a8287add5','160.0.8176.0']
]);
export const previousCompatibilityKeys=[...previousReleases.keys()].flatMap(key=>[key,key+'-private']);
export function legacyVersionFor(key:string){return previousReleases.get(key.replace(/-private$/,''));}

async function directory(path:string,create=false){
  if(create)await mkdir(path).catch((e:NodeJS.ErrnoException)=>{if(e.code!=='EEXIST')throw e;});
  const entry=await lstat(path);
  if(!entry.isDirectory()||entry.isSymbolicLink()||(await realpath(path)).toLowerCase()!==resolve(path).toLowerCase())
    throw Error('Pasta de migração redirecionada ou inválida.');
  return path;
}

async function signature(root:string,copyTo?:string){
  const tree=createHash('sha256');
  async function walk(parent:string){
    for(const name of (await readdir(join(root,parent))).sort()){
      const relative=join(parent,name),file=join(root,relative),s=await lstat(file);
      if(s.isSymbolicLink()||(!s.isDirectory()&&!s.isFile()))throw Error('O perfil contém um vínculo ou arquivo especial.');
      tree.update(JSON.stringify([relative,s.isDirectory()?'dir':'file'])+'\n');
      if(s.isDirectory()){
        if(copyTo)await mkdir(join(copyTo,relative));
        await walk(relative);
      }else{
        if(copyTo)await copyFile(file,join(copyTo,relative),constants.COPYFILE_EXCL);
        const hash=createHash('sha256');
        for await(const chunk of createReadStream(file))hash.update(chunk);
        tree.update(hash.digest());
      }
    }
  }
  await walk('');
  return tree.digest('hex');
}

// Keep the original release key in SQLite, including its RTC links and UUID.
// A valid receipt identifies the separate, published copy even after it has evolved.
export async function prepareLegacyCopy(workspace:string,sourceKey:string,targetKey:string,id:string,ensureIdle:(path:string)=>Promise<void>){
  const version=legacyVersionFor(sourceKey);
  if(!version || !/^privacy160-160\.0\.8176\.0-[a-f0-9]{16}$/.test(targetKey) || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id))
    throw Error('Origem ou destino de migração inválido.');
  const base=await directory(join(await directory(workspace),'compatibility-profiles'));
  const destKey=targetKey+(sourceKey.endsWith('-private')?'-private':'');
  const targetRoot=await directory(join(base,destKey),true),target=join(targetRoot,id);
  const receipt='.studio-migration.json';
  const existing=await lstat(target).catch((e:NodeJS.ErrnoException)=>{if(e.code!=='ENOENT')throw e;return null;});
  if(existing){
    await directory(target);
    const proof=join(target,receipt),info=await lstat(proof);
    if(!info.isFile()||info.isSymbolicLink()||info.size>4096)throw Error('Recibo de migração inválido.');
    const data=JSON.parse(await readFile(proof,'utf8'));
    if(data.id!==id||data.source!==sourceKey||data.target!==destKey||!/^[0-9a-f]{64}$/.test(data.sha256))
      throw Error('A pasta de destino já pertence a outro perfil. Os dados foram preservados.');
    return target;
  }
  let source:string;
  try{
    source=await directory(join(await directory(join(base,sourceKey)),id));
  }catch(error){
    if((error as NodeJS.ErrnoException).code==='ENOENT')throw Error('Dados do perfil antigo ausentes. Confira o backup antes de abrir uma sessão vazia.');
    throw error;
  }
  await ensureIdle(source);
  const names=await readdir(source);
  if(names.some(n=>n.toLowerCase()===receipt))throw Error('Recibo inesperado no perfil de origem.');
  if(names.length && (await readFile(join(source,'Last Version'),'utf8')).trim()!==version)
    throw Error('A versão dos dados não corresponde ao motor de origem. Migração interrompida.');
  if(names.includes('Local State')){
    const state=JSON.parse(await readFile(join(source,'Local State'),'utf8'));
    if(state.os_crypt?.app_bound_encrypted_key)
      throw Error('O Windows vincula a chave deste perfil ao executável anterior. A origem foi preservada; use o procedimento de recuperação do navegador.');
  }else if(names.some(n=>n==='Default'||/^Profile [0-9]+$/.test(n))){
    throw Error('Local State ausente no perfil antigo. Feche o navegador de origem e confira o backup antes da migração.');
  }
  // Publish only after a fresh read of both trees. On interruption the original
  // and any incomplete staging directory remain available for recovery.
  const stage=await directory(join(targetRoot,'.migration-'+randomUUID()),true);
  const snapshot=await signature(source,stage);
  if(await signature(stage)!==snapshot || await signature(source)!==snapshot)throw Error('A cópia do perfil diverge da origem.');
  await ensureIdle(source);
  await writeFile(join(stage,receipt),JSON.stringify({id,source:sourceKey,target:destKey,sha256:snapshot}),{flag:'wx'});
  await rename(stage,target);
  return target;
}
