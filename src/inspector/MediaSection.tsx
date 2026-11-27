import {useState} from 'react';
import {mediaKinds,type MediaKind,type MediaPolicy} from '../shared/media';
import {testMedia,type MediaRead,type MediaTrial} from './media';

export function MediaSection({policy,reading,trials,onTrial,virtualCameras,virtualAudio}:{virtualAudio?:{inputs:number;outputs:number};virtualCameras?:number;policy:MediaPolicy;reading:MediaRead|null;trials:Partial<Record<MediaKind,MediaTrial>>;onTrial:(v:MediaTrial)=>void}) {
  const [busy,setBusy]=useState<MediaKind|null>(null),[error,setError]=useState('');
  async function request(kind:MediaKind) {
    setBusy(kind);setError('');
    try{onTrial(await testMedia(kind,policy));}
    catch{setError('Falha na coleta de mídia.');}
    finally{setBusy(null);}
  }
  return <section className="comparison"><h3>Câmera e microfone</h3>
    <p>Origem do Inspector · {location.origin}. Cada teste solicita um dispositivo e encerra a captura assim que o navegador responde.</p>
    {mediaKinds.map(kind=><div key={kind}><h4>{kind==='camera'?'Câmera':'Microfone'}</h4>
      <p>Perfil · {policy[kind]==='block'?'Bloquear':'Perguntar'}. Permissão observada nesta origem · {reading?.permissions[kind]??'Não medida'}.</p>
      <button disabled={busy!==null} onClick={()=>void request(kind)}>{kind==='camera'?'Testar câmera':'Testar microfone'}</button>
      <p>{busy===kind?'Aguardando o navegador…':trials[kind]?.result??'Captura não testada'}</p></div>)}
    <h4>Dispositivos expostos à origem</h4>
    {virtualCameras!==undefined && <p>Câmeras sintéticas configuradas · {virtualCameras}. Entradas de vídeo visíveis nesta origem · {reading?.devices?.filter(d=>d.kind==='videoinput').length??'Não medido'}.</p>}
    {virtualCameras!==undefined && <p>Entradas / saídas de áudio configuradas · {virtualAudio?.inputs??3} / {virtualAudio?.outputs??3}.
      {' '}Visíveis à origem · {reading?.devices?.filter(d=>d.kind==='audioinput').length??'Não medido'} / {reading?.devices?.filter(d=>d.kind==='audiooutput').length??'Não medido'}.</p>}
    <p>{reading?.enumeration??'Não medido'} · {reading?.devices?.length??'—'} registro(s).</p>
    {!!reading?.devices?.length && <ul>{reading.devices.map((d,i)=><li key={i}>{d.kind} · {d.label||'Nome oculto'} · ID {d.deviceId} · grupo {d.groupIdVisible?'visível':'oculto'}</li>)}</ul>}
    <small>A enumeração pode expor informações mesmo com a captura bloqueada. O navegador pode ocultar dispositivos e nomes antes da autorização.</small>
    {error && <p role="alert">{error}</p>}</section>;
}
