import {useState} from 'react';
import {summarizeInstallation} from '../shared/installation-health';
import {catalogStorageKey,decodeCatalog,type ReferenceEntry} from '../shared/reference-catalog';

export function InstallationHealth(){
  const [result,setResult]=useState<ReturnType<typeof summarizeInstallation>>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [show,setShow]=useState(false);
  async function refresh(){
    setBusy(true);setError('');setResult(undefined);setShow(false);
    try{
      const [profiles,inventory]=await Promise.all([window.desktop.profiles.list(),window.desktop.engineInventory()]);
      let refs: ReferenceEntry[]|null=null;
      try{const raw=localStorage.getItem(catalogStorageKey);refs=raw?decodeCatalog(JSON.parse(raw)):[];}catch{/* no overwrite */}
      setResult(summarizeInstallation(profiles,inventory,refs));
    }catch{setError('Não foi possível concluir a consulta. Nenhum dado foi alterado.');}
    finally{setBusy(false);}
  }
  return <section className="engine-inventory" aria-labelledby="health-title">
    <div className="engine-inventory-head"><div><h2 id="health-title">Diagnóstico da instalação</h2><p>Consulta local, sem abrir perfis nem acessar a rede.</p></div><button type="button" className="secondary" disabled={busy} onClick={()=>void refresh()}>{busy?'Consultando…':'Verificar instalação'}</button></div>
    {error&&<p role="alert">{error}</p>}
    {result&&<><div className="engine-cards"><article><strong>Perfis</strong><span className="engine-number">{result.profiles.total}</span><small>{result.profiles.open} abertos · {result.profiles.error} com erro</small><small>{result.profiles.measured} com medição registrada (não necessariamente atual)</small></article><article><strong>Conflitos de versão</strong><span className="engine-number">{result.motors.reduce((n,m)=>n+m.attention,0)}</span><small>Veja detalhes no Gerenciador de motores.</small></article><article><strong>Catálogo local</strong><span className="engine-number">{result.catalog.count??'—'}</span><small>{result.catalog.available?'Resumos registrados':'Não foi possível ler o catálogo.'}</small></article></div>
    <p className="engine-note">Consulta: {new Date(result.checkedAt).toLocaleString('pt-BR')}. Não é uma avaliação de segurança.</p>
    <button className="secondary" type="button" onClick={()=>setShow(!show)}>{show?'Ocultar resumo':'Preparar resumo para suporte'}</button>{show&&<label>Resumo sem nomes, UUIDs, IPs ou credenciais<textarea readOnly rows={8} value={JSON.stringify(result,null,2)} onFocus={event=>event.currentTarget.select()}/></label>}</>}
  </section>;
}
