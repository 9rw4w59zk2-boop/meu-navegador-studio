import {readFile} from 'node:fs/promises';
import type {ChildProcess} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';

export async function readEndpointRecord(file:string){
  try{return await readFile(file,'utf8');}
  catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return null;throw error;}
}

// Chromium binds the port itself and writes both the port and a fresh browser ID
// in its own user-data directory. A previous launch may have left its record.
export async function waitForProfileEndpoint(file:string,previous:string|null,child:ChildProcess,deadline:number){
  let failure:Error|undefined;
  const onError=(error:Error)=>{failure=error;};
  child.on('error',onError);
  try{
    while(Date.now()<deadline){
      if(failure)throw failure;
      if(child.exitCode!==null || child.signalCode!==null)throw Error('Inicialização: o Chromium encerrou antes de disponibilizar o controle do perfil.');
      const raw=await readEndpointRecord(file);
      if(raw && raw!==previous){
        const record=/^([1-9]\d{0,4})\r?\n(\/devtools\/browser\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})\s*$/i.exec(raw);
        if(record && Number(record[1])<=65535)return 'ws://127.0.0.1:'+record[1]+record[2];
      }
      await delay(50);
    }
    throw Error('Inicialização: o processo não publicou um novo endereço de controle no diretório deste perfil.');
  }finally{child.off('error',onError);}
}

// DevToolsActivePort can exist even if the sandboxed browser dies during the handshake.
export async function whileBrowserIsAlive<T>(child:ChildProcess,connect:()=>Promise<T>):Promise<T>{
  const stopped=()=>new Error('Inicialização: o Chromium encerrou durante a conexão com o perfil.');
  if(child.exitCode!==null || child.signalCode!==null)throw stopped();
  let onExit!:()=>void;
  const exit=new Promise<never>((_,reject)=>{onExit=()=>reject(stopped());});
  child.once('exit',onExit);
  try{return await Promise.race([connect(),exit]);}
  finally{child.off('exit',onExit);}
}
