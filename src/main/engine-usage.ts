import {resolve} from 'node:path';
import {realpathSync,existsSync} from 'node:fs';
type Use={users:Set<symbol>;maintenance:boolean};
const uses=new Map<string,Use>();
function state(binary:string){
  let key=existsSync(binary)?realpathSync.native(binary):resolve(binary);
  if(process.platform==='win32')key=key.toLowerCase();
  let entry=uses.get(key);if(!entry){entry={users:new Set(),maintenance:false};uses.set(key,entry);}
  return entry;
}
/** Includes launches in progress and utility contexts, across both workspaces. */
export function useEngine(binary:string){
  const entry=state(binary);
  if(entry.maintenance)throw Error('Aguarde a instalação ou o reparo deste motor.');
  const token=Symbol();entry.users.add(token);
  return ()=>{entry.users.delete(token);};
}
export function maintainEngine(binary:string){
  const entry=state(binary);
  if(entry.maintenance)throw Error('Aguarde a operação deste motor.');
  if(entry.users.size)throw Error('Feche os perfis deste motor nos modos Normal e Avançado antes de alterá-lo.');
  entry.maintenance=true;
  return ()=>{entry.maintenance=false;};
}
