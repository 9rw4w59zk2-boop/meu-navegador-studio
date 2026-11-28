import type {CompatibilityRtc} from '../shared/bridge';
import {engineLabel} from '../shared/engine-label';
import {FingerprintCatalog} from './FingerprintCatalog';
import bundled from '../../resources/engine-packages/bundled.json';
import {useCallback,useEffect,useRef,useState} from 'react';

import privacy160 from '../../resources/engine-packages/privacy160-releases.json';

function RtcControl({value,change,state,disabled}:{value:CompatibilityRtc;change:(rtc:CompatibilityRtc)=>void;
  state:Awaited<ReturnType<typeof window.desktop.compatibilityEngine>>;disabled:boolean}){
  return <label>WebRTC<select disabled={disabled} value={value.mode==='proxyOnly'?value.source:value.mode} onChange={event=>{
    const key=event.target.value;
    change(key==='inherit'||key==='default'||key==='blocked'?{mode:key}:{mode:'proxyOnly',source:key});
  }}>
    <option value="inherit">Herdar os padrões do perfil</option><option value="default">Real · conexão direta</option>
    <option value="blocked" disabled={!state.supportsRtcBlock}>{state.supportsRtcBlock?'Desativado':'Desativado · indisponível neste motor'}</option>
    <optgroup label="Somente proxy · usar a rota ativa de">
      {state.routes.map(route=><option key={route.id} value={route.id}>Somente proxy · {route.name}</option>)}
      {value.mode==='proxyOnly'&&!state.routes.some(route=>route.id===value.source)&&<option value={value.source}>Rota indisponível · abertura bloqueada</option>}
      {!state.routes.length&&<option disabled>Cadastre um proxy em Perfis para usar esta opção.</option>}
    </optgroup>
  </select></label>;
}
export function CompatibilityPanel(){
  const [id,setId]=useState(privacy160[0].id);
  return <>
    {privacy160.length>1 && <label>Pacote de compatibilidade<select value={id} onChange={event=>setId(event.target.value)}>
      {privacy160.map(release=><option key={release.id} value={release.id}>{release.name}</option>)}
    </select></label>}
    <CompatibilityRelease key={id} releaseId={id}/>
  </>;
}
export function CompatibilityRelease({releaseId,initialName='',initialHome=''}:{releaseId?:string;initialName?:string;initialHome?:string}){
  const [rtc,setRtc]=useState<CompatibilityRtc>({mode:'inherit'});
  const [catalog,setCatalog]=useState<import('../shared/fingerprint-pool').CatalogChoice>();
  useEffect(()=>setCatalog(undefined),[releaseId]);
  const [maskWebgl,setMaskWebgl]=useState(false);
  const api=window.desktop.compatibilityEngine;
  const [state,setState]=useState<Awaited<ReturnType<typeof api>>>();
  const [busy,setBusy]=useState(''),[error,setError]=useState(''),[name,setName]=useState(initialName),[home,setHome]=useState(initialHome);
  const [source,setSource]=useState('');
  const [fullUserAgent,setFullUserAgent]=useState(false);
  const [restricted,setRestricted]=useState(false);
  const [progress,setProgress]=useState({bytes:0,total:0,speed:0});
  const started=useRef<{time:number;bytes:number}|null>(null);
  const downloading=busy==='install'||busy==='installFrom'||!!state?.busy;
  const mib=(bytes:number)=>(bytes/1048576).toLocaleString('pt-BR',{maximumFractionDigits:1});
  const refresh=useCallback(()=>{void api('status',undefined,releaseId).then(setState).catch(()=>setError('Catálogo de compatibilidade indisponível.'));},[api,releaseId]);
  useEffect(()=>{refresh();window.addEventListener('focus',refresh);return ()=>window.removeEventListener('focus',refresh);},[refresh]);
  useEffect(()=>window.desktop.onEngineDownloadProgress((bytes,total,key)=>{if(key!==(releaseId??privacy160[0].id))return;
    const now=performance.now();
    if(!started.current||bytes<started.current.bytes)started.current={time:now,bytes};
    const speed=(bytes-started.current.bytes)*1000/Math.max(1,now-started.current.time);
    setProgress({bytes,total:total??0,speed});}),[releaseId]);
  async function run(action:Parameters<typeof api>[0],input?:Parameters<typeof api>[1]){
    setBusy(action);setError('');started.current=null;setProgress({bytes:0,total:0,speed:0});
    try{setState(await api(action,input,releaseId));if(action==='create'){setName('');setHome('');}}
    catch(e){setError(e instanceof Error?e.message:'Operação indisponível.');}
    finally{setBusy('');refresh();}
  }
  return <section><h3>Motor de compatibilidade</h3><strong>{state && engineLabel(state.name)}</strong>
    <p>Para testar conteúdo confiável. Cada perfil usa armazenamento próprio. Somente proxy encaminha a navegação e restringe o WebRTC à rota escolhida.</p>
    {state&&<details><summary>Origem e integridade do pacote</summary>
      <p>{state.downloadOrigin??'Hospedagem pendente. Use o ZIP local ou informe um espelho HTTPS autorizado.'}</p>
      <p>SHA-256 fixado na central · <code>{state.sha256}</code></p>
      <small>A instalação confere o ZIP e cada arquivo extraído com o catálogo desta versão.</small></details>}
    {state&&!state.installed&&!state.incomplete&&<>{state.downloadable&&<button type="button" disabled={!!busy} onClick={()=>void run('install')}>{state.partialBytes?'Retomar e instalar':'Baixar e instalar da fonte configurada'}</button>}
      <button type="button" disabled={!!busy} onClick={()=>void run('import')}>Instalar ZIP verificado</button>
      {releaseId && <details><summary>Instalar de um servidor HTTPS</summary>
        <label>URL do ZIP correspondente a esta versão<input value={source} type="url" onChange={e=>setSource(e.target.value)}/></label>
        <button type="button" disabled={!!busy||!source.trim()} onClick={()=>void run('installFrom',source.trim())}>{state.partialBytes?'Retomar e instalar':'Baixar, verificar e instalar'}</button>
      </details>}</>}
    {!downloading&&!!state?.partialBytes&&!state.installed&&<p>{mib(state.partialBytes)} de {mib(state.packageBytes)} MiB salvos. Retome pela fonte do pacote. <button type="button" disabled={!!busy} onClick={()=>void run('discardDownload')}>Descartar download parcial</button></p>}
    {downloading&&<><p role="status">{progress.total?Math.floor(progress.bytes*100/progress.total):0}% · {mib(progress.bytes)} de {mib(progress.total||state?.packageBytes||0)} MiB · {mib(progress.speed)} MiB/s</p><progress max={progress.total||undefined} value={progress.total?progress.bytes:undefined}/>
      {progress.total>0&&progress.bytes===progress.total?<span>Conferindo o pacote e instalando…</span>:<button type="button" onClick={()=>void api('cancel',undefined,releaseId).catch(()=>setError('Falha ao solicitar cancelamento.'))}>Pausar download</button>}</>}
    {state?.incomplete&&<p role="alert">Faltam arquivos desta versão.</p>}
    {state && (state.installed||state.incomplete)&&<button type="button" disabled={!!busy||state.profiles.some(p=>p.open)} onClick={()=>void run('repair')}>Conferir e reparar com ZIP</button>}
    {state?.installed&&<><button type="button" disabled={!!busy||state.profiles.some(p=>p.open)} onClick={()=>void run('remove')}>Remover motor e manter perfis</button>
      <label>Nome do perfil de compatibilidade<input value={name} onChange={e=>setName(e.target.value)} maxLength={120}/></label>
      <label>Página HTTPS inicial (opcional)<input value={home} onChange={e=>setHome(e.target.value)}/></label>
      <label><input type="checkbox" checked={fullUserAgent} onChange={e=>setFullUserAgent(e.target.checked)}/>Divulgar a versão completa deste motor no User-Agent</label>
      {state.supportsMetadata&&<label><input type="checkbox" checked={maskWebgl} onChange={e=>setMaskWebgl(e.target.checked)}/>Proteger fabricante e renderizador WebGL 1 e 2</label>}
      <label><input type="checkbox" checked={restricted} onChange={event=>setRestricted(event.target.checked)}/>Bloquear localização, câmera e microfone (WebRTC herdado restringe UDP direto){releaseId?' e reduzir os identificadores WebGPU':''}</label>
      <RtcControl value={rtc} change={setRtc} state={state} disabled={!!busy}/>
      {releaseId&&bundled.includes(releaseId)&&<FingerprintCatalog engine={releaseId} choice={catalog} onChange={setCatalog}/>}
      <button type="button" disabled={!!busy||!name.trim()} onClick={()=>void run('create',{name,home,restricted,rtc,fullUserAgent,catalog,maskWebgl:!!state.supportsMetadata&&maskWebgl})}>Criar perfil nesta versão</button></>}
    {state?.profiles.map(row=><div key={row.id}>{row.name} · {state.version}{row.catalogReference?' · '+row.catalogReference:''}{row.restricted?' · Bloqueios nativos':''}
      {state.supportsMetadata&&<label><input type="checkbox" disabled={!!busy||row.open} checked={row.maskWebgl} onChange={e=>void run('setMetadata',{id:row.id,maskWebgl:e.target.checked})}/>Proteger identificação WebGL</label>}
      {row.routeError && <p role="status">{row.routeError}</p>}
      <RtcControl value={row.rtc} state={state} disabled={!!busy||row.open} change={rtc=>void run('setRtc',{id:row.id,rtc})}/>
      {row.open&&<button type="button" disabled={!!busy} onClick={()=>void run('inspect',row.id)}>Inspector do perfil</button>}
      <label><input type="checkbox" checked={row.fullUserAgent} disabled={!!busy||row.open}
        onChange={e=>void run('setPrecision',{id:row.id,fullUserAgent:e.target.checked})}/>Versão completa no User-Agent</label> <button type="button" disabled={!!busy||!state.installed} onClick={()=>void run(row.open?'close':'open',row.id)}>{row.open?'Fechar':'Abrir'}</button></div>)}
    {error&&<p role="alert">{error}</p>}</section>;
}
