import type {Page} from 'playwright-core';
import {startRtcLab} from './rtc-lab';

export function localRtcSession(localRoute:boolean) {
  let current:ReturnType<typeof startRtcLab>|undefined;
  let deadline:NodeJS.Timeout|undefined;
  const close=async()=>{
    const lab=current;current=undefined;clearTimeout(deadline);
    if(lab)await lab.then(l=>l.stop(),()=>{});
  };
  async function run(operation:unknown,id?:unknown){
    if(operation==='start'){
      if(current)throw new Error('Teste em execução.');
      if(!localRoute)throw new Error('O laboratório local requer rota direta ou proxy em loopback.');
      const pending=current=startRtcLab();
      deadline=setTimeout(()=>void close(),35000);
      try{
        const lab=await pending;
        if(current!==pending)throw new Error('Teste encerrado.');
        return {id:lab.id,port:lab.ports.tcp4,ports:lab.ports,credential:lab.secret};
      }catch(e){if(current===pending)await close();throw e}
    }
    if(operation!=='finish' || !current)throw new Error('Ensaio indisponível.');
    const pending=current,lab=await pending;
    if(current!==pending || lab.id!==id)throw new Error('Ensaio inválido.');
    const trace=lab.trace();await close();return trace;
  }
  return {run,close};
}

export async function bindRtcDiagnostic(page:Page,url:string,localRoute:boolean){
  const session=localRtcSession(localRoute);
  page.on('close',()=>void session.close());
  page.on('framenavigated',frame=>{if(frame===page.mainFrame())void session.close();});
  await page.exposeBinding('rtcDiagnostic',({frame},operation:unknown,id:unknown)=>{
    if(frame!==page.mainFrame() || frame.url()!==url)throw Error('Origem inválida.');
    return session.run(operation,id);
  });
}
