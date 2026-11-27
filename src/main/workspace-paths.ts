import {join,resolve} from 'node:path';
import {mkdirSync,lstatSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {workspaceMode,type WorkspaceMode} from '../shared/workspace';
export function workspaceRoot(base:string,mode:WorkspaceMode){
  workspaceMode(mode);
  return mode==='normal'?resolve(base):join(resolve(base),'workspaces','advanced');
}
export function ensureWorkspace(base:string,mode:WorkspaceMode){
  const root=workspaceRoot(base,mode);
  // Existing normal catalogue stays exactly where it is. Advanced never aliases it.
  if(mode==='advanced'){
    for(const path of [join(resolve(base),'workspaces'),root]){
      mkdirSync(path,{recursive:true});
      const info=lstatSync(path);
      if(!info.isDirectory()||info.isSymbolicLink())throw Error('Pasta do modo Avançado redirecionada.');
    }
  }else mkdirSync(root,{recursive:true});
  return root;
}
export class WorkspacePreference {
  private readonly file:string;
  private mode:WorkspaceMode='normal';
  constructor(root:string){
    this.file=join(root,'workspace-view.json');
    try{this.mode=workspaceMode(JSON.parse(readFileSync(this.file,'utf8')).mode);}catch{/* A missing preference selects Normal without moving data. */}
  }
  current(){return this.mode;}
  select(input:unknown){
    const mode=workspaceMode(input),temporary=this.file+'.pending';
    writeFileSync(temporary,JSON.stringify({version:1,mode})+'\n',{mode:0o600});
    renameSync(temporary,this.file);this.mode=mode;
    return mode;
  }
}
