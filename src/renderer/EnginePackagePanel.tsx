import {CompatibilityPanel} from './CompatibilityPanel';
import {useEffect,useState} from 'react';
import type {PackageCheck} from '../shared/engine-package';
import {parseExpectedHash} from '../shared/engine-package';
export function EnginePackagePanel(){
 const [sample,setSample]=useState<{name:string;installed:boolean}>();
 useEffect(()=>{void window.desktop.managedPackage().then(setSample).catch(()=>setError('Catálogo local indisponível.'));},[]);
 async function manage(fromFile=false){
   if(!sample)return;setBusy('check');setError('');
   try{setSample(await window.desktop.managedPackage(sample.installed?'remove':fromFile?'file':'install'));}
   catch(e){setError(e instanceof Error?e.message:'Falha na instalação.');}finally{setBusy(null);}
 }
 const [digest,setDigest]=useState('');
 const [url,setUrl]=useState('');
 const [result,setResult]=useState<PackageCheck|null>(null);
 const [busy,setBusy]=useState<'check'|'download'|null>(null);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [progress,setProgress]=useState<{bytes:number;total:number|null}>({bytes:0,total:null});
 useEffect(()=>window.desktop.onEngineDownloadProgress((bytes,total,key)=>{if(!key)setProgress({bytes,total});}),[]);
 function reset(){setProgress({bytes:0,total:null});setResult(null);setError('');setNotice('');}
 async function run(mode:'check'|'download'){
   reset();setBusy(mode);
   try {
     const hash=parseExpectedHash(digest);
     const value=mode==='check'?await window.desktop.verifyEnginePackage(hash):await window.desktop.downloadEnginePackage(url.trim(),hash);
     setResult(value);
     if(!value)setNotice('Operação cancelada.');
     else if(mode==='download')setNotice('Arquivo salvo e verificado. Nenhum motor foi instalado.');
   } catch {setError(mode==='check'?'Não foi possível verificar o arquivo. Confira o SHA-256, o acesso ao arquivo e o limite de 4 GiB.':'Download não concluído. Confira a fonte HTTPS pública (IPv4), o SHA-256, a conexão, o espaço livre e escolha um arquivo novo.');}
   finally{setBusy(null);}
 }
 async function cancel(){try{await window.desktop.cancelEngineDownload();}catch{setError('Não foi possível solicitar o cancelamento.');}}
 return <details className="engine-inventory"><summary>Preparar pacote de motor · download e integridade</summary>
 <p>Use somente pacotes autorizados, com SHA-256 obtido de uma fonte confiável independente. A conferência não instala, extrai ou executa o pacote e não garante compatibilidade nem autenticidade da fonte.</p>
 <label>SHA-256 esperado<input value={digest} disabled={!!busy} maxLength={80} spellCheck={false} autoComplete="off" onChange={e=>{setDigest(e.target.value);reset();}} placeholder="64 caracteres hexadecimais"/></label>
 <button className="secondary" type="button" disabled={!!busy||!digest.trim()} onClick={()=>void run('check')}>{busy==='check'?'Verificando…':'Escolher arquivo e verificar'}</button>
 <label>URL HTTPS do pacote (opcional)<input value={url} disabled={!!busy} maxLength={2048} spellCheck={false} autoComplete="off" onChange={e=>{setUrl(e.target.value);reset();}} placeholder="https://downloads.exemplo.com/motor.zip"/></label>
 <small>Download pela rede da central, sem proxy de perfil. Apenas destinos públicos IPv4, sem redirecionamento. Limite: 4 GiB e 10 minutos. Escolha um arquivo ZIP novo.</small>
 <div><button className="secondary" type="button" disabled={!!busy||!digest.trim()||!url.trim()} onClick={()=>void run('download')}>{busy==='download'?'Baixando e conferindo…':'Baixar e verificar pacote'}</button> {busy==='download'&&<button className="secondary" type="button" onClick={()=>void cancel()}>Cancelar</button>}</div>
 {busy==='download'&&<div role="status"><progress aria-label="Download do motor" max={progress.total||undefined} value={progress.total?progress.bytes:undefined}/> {(progress.bytes/1048576).toFixed(1)} MiB recebidos</div>}
 {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}{result&&<div role="status"><strong>{result.matches?'SHA-256 confere':'SHA-256 divergente — não utilize este arquivo'}</strong><p>{(result.bytes/1024/1024).toFixed(2)} MiB</p><label>SHA-256 calculado<input readOnly value={result.actual} onFocus={e=>e.currentTarget.select()}/></label></div>}
 {sample&&<section><strong>{sample.name}</strong><p>Pacote local de teste com integridade verificada. {sample.installed?'Instalado.':'Disponível.'}</p>
 <button type="button" className="secondary" disabled={!!busy} onClick={()=>void manage()}>{sample.installed?'Remover pacote de teste':'Instalar pacote de teste'}</button>
 {!sample.installed&&<button type="button" disabled={!!busy} className="secondary" onClick={()=>void manage(true)}>Instalar ZIP do catálogo…</button>}</section>}
 <CompatibilityPanel/>
 <p className="engine-note">Novas versões do Chromium para esta central precisam de builds compatíveis e de migração suportada. A distribuição pela internet depende da configuração de uma fonte HTTPS autorizada.</p></details>;
}
