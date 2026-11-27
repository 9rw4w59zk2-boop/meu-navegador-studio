import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ActiveRtc,type ActiveResult,type Lease,type Trace} from './ActiveRtc';
import type {ProfileDiagnostics} from '../main/normal-inspector-page';

export function mountNormalRtc(){
  const node=document.querySelector('#active-rtc');
  const input=document.querySelector<HTMLScriptElement>('#agent-input');
  if(!node || !input)return;
  const {profile}:{profile:ProfileDiagnostics}=JSON.parse(input.textContent!);
  if(!profile.rtcRoute)return;
  const nonce=input.nonce;
  async function request<T>(op:'start'|'finish',id=''):Promise<T>{
    const response=await fetch(location.pathname+'/rtc',{method:'POST',cache:'no-store',redirect:'error',
      headers:{'x-inspector-rtc':op,'x-inspector-id':id,'x-inspector-nonce':nonce}});
    if(!response.ok)throw Error('Ensaio RTC indisponível.');
    return response.json();
  }
  const session={start:()=>request<Lease>('start'),finish:(id:string)=>request<Trace>('finish',id)};
  function Panel(){
    const [report,setReport]=useState<ActiveResult|null>(null);
    if(profile.rtcRoute==='remote-proxy' && profile.rtcRequested!=='blocked')
      return <p>O TURN de teste é local. Para verificar esta rota é necessário um TURN acessível pelo proxy remoto.</p>;
    return <ActiveRtc meta={{requestedPolicy:profile.rtcRequested??'inherit',policy:null,
      route:profile.rtcRoute!,blocked:profile.rtcRequested==='blocked'}} report={report} onResult={setReport} session={session}/>;
  }
  createRoot(node).render(<Panel/>);
}
