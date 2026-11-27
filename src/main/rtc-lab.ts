import {spawn} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {createInterface} from 'node:readline';

export type LabEvent = {kind:string;from:string;to:string;role:string;relay:string;time:string};
export type Ports = {tcp4:number;udp4:number;tcp6?:number;udp6?:number};
export async function startRtcLab(binary=join(__dirname,'rtc-lab.exe')) {
  const secret=randomBytes(32).toString('hex'), id=randomUUID();
  const child=spawn(binary,[],{stdio:['pipe','pipe','ignore'],windowsHide:true});
  const events:LabEvent[]=[];
  // Keep the small metadata stream drained even after the report reaches its limit.
  let truncated=false, ended=false;
  const lines=createInterface({input:child.stdout});
  const exited=new Promise<void>(resolve=>{
    child.once('close',()=>{ended=true;resolve()});
  });
  child.stdin.on('error',()=>{});
  async function stop(){
    child.stdin.end();
    const deadline=setTimeout(()=>{if(!ended)child.kill()},1500);
    try{await exited}finally{clearTimeout(deadline)}
  }
  let timer:NodeJS.Timeout|undefined;
  try{
    const ports=await new Promise<Ports>((resolve,reject)=>{
      const fail=()=>reject(new Error('Servidor STUN/TURN local indisponível.'));
      child.once('error',fail);child.once('exit',fail);
      timer=setTimeout(fail,4500);
      lines.on('line',line=>{
        let data;try{data=JSON.parse(line)}catch{return}
        if(data.kind==='ready' && Number.isInteger(data.ports?.tcp4))resolve(data.ports);
        else if(typeof data.from==='string'){
          if(events.length<512)events.push(data);else truncated=true;
        }
      });
      child.stdin.write(secret+'\n');
    });
    return {id,ports,secret,stop,trace:()=>({events:events.slice(),truncated,ended})};
  }catch(e){await stop();throw e}finally{clearTimeout(timer)}
}
