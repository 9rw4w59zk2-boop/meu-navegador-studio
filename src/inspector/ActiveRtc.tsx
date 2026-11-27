import {useEffect,useRef,useState} from 'react';
import type {LabEvent,Ports} from '../main/rtc-lab';
import {RtcPeer,awaitEcho,type RtcStats} from './rtc-peer';

export type Lease={id:string;port:number;ports:Ports;credential:string};
export type Trace={events:LabEvent[];truncated:boolean;ended:boolean};
declare global {interface Window {
  rtcDiagnostic:{(op:'start'):Promise<Lease>; (op:'finish',id:string):Promise<Trace>};
}}
export interface ActiveResult {
  measuredAt:string; scope:'local';requestedPolicy:string;policy:string|null;route:string;state:string;outcome:string;
  transport?:keyof Ports;profile?:RtcStats;peer?:RtcStats;server?:Trace;
}
type RtcInput={requestedPolicy:string;policy:string|null;route:string;blocked:boolean};
type DiagnosticSession={start:()=>Promise<Lease>;finish:(id:string)=>Promise<Trace>};
const laboratorySession:DiagnosticSession={start:()=>window.rtcDiagnostic('start'),finish:id=>window.rtcDiagnostic('finish',id)};
export function ActiveRtc({meta,report,onResult,session=laboratorySession}:{meta:RtcInput;report:ActiveResult|null;onResult:(r:ActiveResult|null)=>void;session?:DiagnosticSession}){
  const [busy,setBusy]=useState(false);
  const [transport,setTransport]=useState<keyof Ports>('tcp4');
  const running=useRef<AbortController|null>(null);
  useEffect(()=>()=>{running.current?.abort();running.current=null},[]);
  async function run(){
    if(running.current)return;
    const control=running.current=new AbortController();
    setBusy(true);onResult(null);
    const result:ActiveResult={measuredAt:new Date().toISOString(),scope:'local',transport,policy:meta.policy,
      requestedPolicy:meta.requestedPolicy,
      route:meta.route,state:'Inconclusivo',outcome:'Inconclusivo'};
    let left:RtcPeer|undefined,right:RtcPeer|undefined,lease:Lease|undefined;
    const close=()=>{left?.close();right?.close()};
    control.signal.addEventListener('abort',close);
    try {
      if(meta.blocked){
        try{const pc=new RTCPeerConnection();pc.close();result.outcome='Divergência observada';}
        catch(e){
          result.state=e instanceof Error?e.name:'Falha de coleta';
          if(e instanceof DOMException && e.name==='NotAllowedError')result.outcome='Bloqueio da conexão confirmado';
        }
        return;
      }
      lease=await session.start();
      control.signal.throwIfAborted();
      const port=lease.ports[transport];
      if(!port){result.state='Transporte indisponível neste laboratório';return;}
      const host=transport.endsWith('6')?'[::1]':'127.0.0.1',protocol=transport.startsWith('udp')?'udp':'tcp';
      const config=(username:string):RTCConfiguration=>({iceTransportPolicy:'relay',iceServers:[{
        urls:'turn:'+host+':'+port+'?transport='+protocol,username,credential:lease!.credential}]});
      left=new RtcPeer(config('profile'),false);right=new RtcPeer(config('peer'),true);
      await left.accept(await right.answer(await left.offer()));
      const client=left,peer=right;
      const ok=await awaitEcho(()=>client.exchange(),async()=>{
        await peer.receive(client.drain());await client.receive(peer.drain());
      });
      result.profile=await left.stats();result.peer=await right.stats();
      result.state=ok?'Mensagem devolvida':'Sem eco no prazo';
      if(!ok && protocol==='udp' && result.route==='direct'){
        result.state='Sem eco UDP no TURN desta máquina. A rota até outra máquina precisa de um ensaio externo.';
      }
    }catch(e){
      result.state=lease?'Negociação interrompida':String(e).includes('proxy em loopback')?
        'O proxy é remoto. Este laboratório dispõe somente de um TURN local.':'Servidor do laboratório local indisponível';
    }
    finally{
      close();control.signal.removeEventListener('abort',close);
      if(lease)try{result.server=await session.finish(lease.id)}catch{}
      if(result.state==='Mensagem devolvida'){
        const chosen=result.profile?.selected?.local;
        const serverAddress=(transport.endsWith('6')?'[::1]':'127.0.0.1')+':'+lease?.ports[transport];
        const confirmed=chosen?.type==='relay' && chosen.relayProtocol===(transport.startsWith('udp')?'udp':'tcp') &&
          result.profile?.dtls==='connected' && result.peer?.dtls==='connected' &&
          !!result.profile.received && !!result.peer.received && !result.server?.truncated && result.server?.events.some(e=>e.role==='profile' && e.kind.startsWith('allocation') &&
            e.to===serverAddress && e.relay===chosen.address+':'+chosen.port);
        if(confirmed)result.outcome=result.route==='direct'?'Rota local pelo TURN confirmada':
          'Eco pelo TURN confirmado; caminho até o proxy sem confirmação independente';
        else result.outcome='Inconclusivo quanto ao caminho até o TURN';
      }
      if(control.signal.aborted){result.state='Encerrado';result.outcome='Inconclusivo';}
      if(running.current===control){running.current=null;onResult(result);setBusy(false)}
    }
  }
  return <section><h2>Diagnóstico ativo de WebRTC</h2>
    <p>Usa a rede para trocar uma mensagem entre dois peers deste perfil, pelo TURN local. A família escolhida se refere à conexão até o servidor. O relay usa IPv4. O laboratório aceita rota direta ou proxy local. Câmera e microfone permanecem desligados.</p>
    <p>Preferência salva · {meta.requestedPolicy} · Política efetiva · {meta.policy??'sem leitura independente'} · Rota configurada · {meta.route}</p>
    <label>Transporte até o TURN <select value={transport} disabled={busy} onChange={e=>setTransport(e.target.value as keyof Ports)}>
      <option value="tcp4">TCP · IPv4</option><option value="tcp6">TCP · IPv6</option>
      <option value="udp4">UDP · IPv4</option><option value="udp6">UDP · IPv6</option>
    </select></label>
    <button onClick={run} disabled={busy}>Testar WebRTC</button>{busy && <button onClick={()=>running.current?.abort()}>Encerrar teste</button>}
    {busy && <p role="status">Negociando ICE e aguardando eco…</p>}
    {report && <div aria-label="Resultado WebRTC"><p>{report.state} · {report.outcome}</p>
      {report.profile && <p>ICE {report.profile.ice} · DTLS {report.profile.dtls ?? 'indisponível'} · {report.profile.sent} bytes enviados · {report.profile.received} bytes recebidos.</p>}
      {report.profile?.selected && <p>Candidato local selecionado · {report.profile.selected.local.type} · {report.profile.selected.local.address}:{report.profile.selected.local.port} · transporte até o relay {report.profile.selected.local.relayProtocol ?? 'indisponível'}.</p>}
      {report.server?.events.filter(e=>e.role==='profile' && e.kind.startsWith('allocation')).map((e,i)=><p key={i}>Origem recebida pelo TURN · {e.from} · relay alocado {e.relay}.</p>)}
      {report.route!=='direct' && <p>A confirmação do túnel exige o registro correspondente no proxy.</p>}
      <details><summary>Candidatos, par selecionado e registros locais</summary><pre>{JSON.stringify(report,null,2)}</pre></details></div>}
  </section>;
}
