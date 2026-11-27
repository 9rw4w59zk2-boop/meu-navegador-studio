import { spawn } from 'node:child_process';
import { isAbsolute,join } from 'node:path';
import { createInterface } from 'node:readline';
import { profileId } from './profile-store';

export interface SessionLock { lost:boolean; release():Promise<void> }

// SMB arbitrates the exclusive Windows handle. The file may remain after use.
// Its existence, contents and modification time never grant ownership.
export function acquireSessionLock(id:string,onLost:()=>void):Promise<SessionLock> {
  const directory=process.env.MEU_NAVEGADOR_LOCK_DIR;
  if(!directory || !isAbsolute(directory))throw Error('Bloqueio compartilhado: configure a pasta da estação.');
  const powershell=join(process.env.SystemRoot??'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
  const helper=spawn(powershell,['-NoProfile','-NonInteractive','-ExecutionPolicy','RemoteSigned','-File',
    join(__dirname,'../scripts/bloqueio-compartilhado.ps1'),'-Directory',directory,'-Profile',profileId(id)],
    {windowsHide:true,stdio:['pipe','pipe','ignore']});
  return new Promise((resolve,reject)=>{
    let held=false,released=false,lost=false;
    const done=new Promise<void>(finish=>helper.once('close',()=>finish()));
    const lines=createInterface({input:helper.stdout});
    const failed=(reason:string)=>{
      if(released || lost)return;
      lost=true;
      if(held)onLost();else reject(Error(reason));
    };
    const timeout=setTimeout(()=>{
      failed('Bloqueio compartilhado: pasta sem resposta.');helper.stdin.end();
    },8000);
    const handle:SessionLock={
      get lost(){return lost;},
      async release(){
        if(!released){released=true;clearTimeout(timeout);helper.stdin.end();}
        const terminate=setTimeout(()=>helper.kill(),8000);
        try{await done;}finally{clearTimeout(terminate);}
      }
    };
    lines.on('line',line=>{
      if(line!=='held' || lost || released)return;
      timeout.refresh();
      if(!held){held=true;resolve(handle);}
    });
    helper.stdin.on('error',()=>{ /* Exit reports the result. */ });
    helper.on('error',()=>failed('Bloqueio compartilhado: o auxiliar não iniciou.'));
    helper.once('close',code=>{
      clearTimeout(timeout);lines.close();
      failed(code===32?'Bloqueio compartilhado: este UUID já está em uso.':'Bloqueio compartilhado: acesso à pasta interrompido.');
    });
  });
}
