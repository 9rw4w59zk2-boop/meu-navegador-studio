import {createServer} from 'node:net';
import {execFile, type ChildProcess} from 'node:child_process';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {whileBrowserIsAlive} from './profile-endpoint';

const loopback='127.0.0.1';
const leases=new Set<number>();
const exec=promisify(execFile);
class PortCollision extends Error {}

async function lease(){
  for(let i=0;i<8;i++){
    const socket=createServer();
    await new Promise<void>((resolve,reject)=>{
      socket.once('error',reject);
      socket.listen({host:loopback,port:0,exclusive:true},resolve);
    });
    const address=socket.address();
    const port=typeof address==='object' && address ? address.port : 0;
    const available=!!port && !leases.has(port);
    if(available)leases.add(port);
    await new Promise<void>(resolve=>socket.close(()=>resolve()));
    if(available)return port;
  }
  throw Error('Não foi possível reservar uma porta local exclusiva.');
}

// The child's PID comes from spawn. Fail closed on foreign or wildcard listeners.
// Do not rely on localized LISTENING text or log endpoint paths.
export function ownsListener(table:string,port:number,pid:number){
  let found=false;
  for(const line of table.split(/\r?\n/)){
    const [protocol,local,remote,,owner]=line.trim().split(/\s+/);
    if(protocol!=='TCP'||!local?.endsWith(':'+port)||!['0.0.0.0:0','[::]:0'].includes(remote))continue;
    if(local!==loopback+':'+port || Number(owner)!==pid)throw new PortCollision('Porta local ocupada por outro listener.');
    found=true;
  }
  return found;
}
async function owns(port:number,pid:number){
  const {stdout}=await exec(join(process.env.SystemRoot!,'System32','netstat.exe'),['-ano'],{
    windowsHide:true,timeout:5000,maxBuffer:8*1024*1024
  });
  return ownsListener(stdout,port,pid);
}
async function endpoint(port:number,child:ChildProcess,deadline:number){
  while(Date.now()<deadline){
    if(!child.pid || child.exitCode!==null || child.signalCode!==null)throw Error('Chromium encerrou durante a abertura.');
    if(await owns(port,child.pid)){
      const origin=loopback+':'+port;
      let metadata;
      try{
        const response=await fetch('http://'+origin+'/json/version',{redirect:'error',signal:AbortSignal.timeout(1500)});
        if(response.ok)metadata=await response.json();
      }catch{ /* HTTP may not yet be ready. */ }
      const ws=metadata?.webSocketDebuggerUrl;
      if(typeof ws==='string' && ws.startsWith('ws://'+origin+'/devtools/browser/') &&
        /^\/devtools\/browser\/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(ws.slice(('ws://'+origin).length)) &&
        await owns(port,child.pid))return ws;
    }
    await delay(120);
  }
  throw Error('Tempo esgotado ao verificar a porta local do Chromium.');
}

export async function startIndividualControl<T>(spawnBrowser:(args:string[])=>ChildProcess,connect:(endpoint:string,timeout:number)=>Promise<T>){
  const deadline=Date.now()+120000;
  for(let attempt=0;attempt<3;attempt++){
    const port=await lease();
    // CDP needs only a loopback debugging port. Do not pass --enable-automation:
    // Chromium sets navigator.webdriver from that switch, and connectOverCDP /
    // Ao vivo / F5 / abas work without it. Ports and ownership checks are unchanged.
    const args=['--remote-debugging-address='+loopback,'--remote-debugging-port='+port];
    let child:ChildProcess|undefined;
    try{
      child=spawnBrowser(args);
      const started=child;
      const ended=new Promise<void>(resolve=>started.once('close',()=>{leases.delete(port);resolve();}));
      try{
        await new Promise<void>((resolve,reject)=>{started.once('error',reject);started.once('spawn',resolve);});
        const ws=await endpoint(port,started,deadline);
        const browser=await whileBrowserIsAlive(started,()=>connect(ws,Math.max(1,deadline-Date.now())));
        if(!started.pid || !(await owns(port,started.pid)) || started.exitCode!==null || started.signalCode!==null)
          throw Error('A propriedade da porta mudou durante a conexão.');
        return {child:started,browser,args};
      }catch(error){
        if(started.pid && started.exitCode===null && started.signalCode===null)started.kill();
        let timer:ReturnType<typeof setTimeout>|undefined;
        try{
          await Promise.race([ended,new Promise<never>((_,reject)=>{
            timer=setTimeout(()=>reject(Error('Encerramento do Chromium pendente.')),5000);
          })]);
        }finally{clearTimeout(timer);}

        throw error;
      }
    }catch(error){
      if(!child)leases.delete(port);
      if(error instanceof PortCollision && attempt<2 && Date.now()<deadline)continue;
      // Library errors can contain full websocket URLs.
      throw Error(error instanceof PortCollision?'Conflito de porta após as tentativas de abertura.':'Falha ao iniciar ou conectar o controle local do Chromium.');
    }
  }
  throw Error('Sem porta de controle disponível.');
}
