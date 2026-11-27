import {engineLabel} from '../shared/engine-label';
import { useEffect, useState } from 'react';
import type { EngineInventory, InventoryState } from '../shared/engine-inventory';
import {catalogStorageKey,decodeCatalog,type ReferenceEntry} from '../shared/reference-catalog';
const labels: Record<InventoryState,string> = {
  available:'Sem conflito registrado',unavailable:'Motor não reconhecido', 'pin-mismatch':'Versão exigida diferente',
  'storage-newer':'Armazenamento de versão mais nova','storage-other-engine':'Armazenamento de outro motor',invalid:'Registro inválido'
};
const engineName = (engine:string) => engine === 'privacy160' ? 'Chromium 160' : 'Electron';
export function EngineInventoryPanel(){
  const [inventory,setInventory]=useState<EngineInventory>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [onlyAttention,setOnlyAttention]=useState(false);
  const [references,setReferences]=useState<ReferenceEntry[]|null>(null);
  function refreshReferences(){
    try { const saved=localStorage.getItem(catalogStorageKey);setReferences(saved?decodeCatalog(JSON.parse(saved)):[]); }
    catch {setReferences(null);}
  }
  // A fresh result is requested each time this panel is mounted or refreshed.
  useEffect(()=>{
    let active=true;
    refreshReferences();
    setBusy(true);
    window.desktop.engineInventory().then(data=>{if(active){setInventory(data);setError('');}})
      .catch(()=>{if(active)setError('Não foi possível consultar os motores. Nenhum dado foi alterado.');})
      .finally(()=>{if(active)setBusy(false);});
    return ()=>{active=false;};
  },[]);
  async function refresh(){
    setBusy(true);setError('');refreshReferences();
    try{setInventory(await window.desktop.engineInventory());}
    catch{setInventory(undefined);setError('Não foi possível atualizar o inventário.');}
    finally{setBusy(false);}
  }
  const rows=inventory?.profiles.filter(row=>!onlyAttention || row.state!=='available')??[];
  return <section className="engine-inventory" aria-labelledby="engine-inventory-title">
    <div className="engine-inventory-head"><div><h2 id="engine-inventory-title">Gerenciador de motores</h2><p>Consulte versões reconhecidas e dependências dos perfis.</p></div>
      <button type="button" className="secondary" disabled={busy} onClick={()=>void refresh()}>{busy?'Consultando…':'Atualizar'}</button></div>
    {error&&<p role="alert">{error}</p>}
    {inventory&&<><div className="engine-cards">{inventory.motors.filter(motor=>motor.engine==='privacy160').map(motor=><article key={motor.engine}>
      <strong>{engineName(motor.engine)}</strong><span className="engine-number">{motor.installed??'Não reconhecido'}</span>
      <small>{motor.profileCount} perfil(is) · {motor.attention} com alerta de versão</small>
      <small>{motor.engine==='electron'?'Catálogo não identifica este motor':!motor.installed?'Sem versão reconhecida para comparar':references===null?'Catálogo não lido':`${references.filter(r=>r.engine===motor.engine&&r.version===motor.installed).length} resumo(s) no catálogo para esta versão`}</small></article>)}</div>
      <p className="engine-note">Consulta: {new Date(inventory.checkedAt).toLocaleString('pt-BR')}. A versão exibida é a reconhecida pelo aplicativo, não uma verificação de segurança ou integridade do binário. Resumos importados são registros de medição, não certificações.</p>
      {inventory.components && <details><summary>Componentes locais do Chromium 160</summary>
        <ul>{inventory.components.map(component=><li key={component.name}>{engineLabel(component.name)} · {component.present?component.version??'Versão indisponível':'Ausente'}{component.present&&!component.recognized?' · versão sem suporte':''}</li>)}</ul>
        <small>As variantes da mesma versão atendem a políticas diferentes do perfil.</small></details>}
      <details><summary>Versões dos perfis · {inventory.profiles.length}</summary>
        <label className="engine-filter"><input type="checkbox" checked={onlyAttention} onChange={e=>setOnlyAttention(e.target.checked)}/> Mostrar somente conflitos</label>
        <div className="engine-table-wrap"><table><thead><tr>{['Perfil','Motor','Versão exigida','Versão registrada','Situação'].map(name=><th key={name} scope="col">{name}</th>)}</tr></thead>
        <tbody>{rows.map((row,i)=><tr key={i}><td>{row.name}<small>{row.group||'Sem grupo'}</small></td><td>{engineName(row.engine)}</td><td>{row.pin??'Sem versão fixada'}</td><td>{row.recordedVersion??'Sem registro'}</td><td className={row.state==='available'?'':'engine-attention'}>{labels[row.state]}</td></tr>)}</tbody></table>
        {!rows.length&&<p>{onlyAttention?'Nenhum conflito listado.':'Nenhum perfil cadastrado.'}</p>}</div>
      </details></>}
    <p className="engine-note">Abertura continua sujeita às verificações do motor e dos arquivos do perfil. Não troque versões nem faça downgrade sem backup e migração compatível. Os pacotes do catálogo podem ser baixados, verificados e instalados ao criar um perfil de compatibilidade.</p>
  </section>;
}
