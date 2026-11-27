import {GpuCapabilityCatalog} from './GpuCapabilityCatalog';
import {useState,type ReactNode} from 'react';
import {InstallationHealth} from './InstallationHealth';
import {EngineInventoryPanel} from './EngineInventoryPanel';
import {EnginePackagePanel} from './EnginePackagePanel';
import {ReferenceCatalog} from './ReferenceCatalog';
import {BackupCheckPanel} from './MaintenancePanels';
import {WorkspaceGuide} from './WorkspaceGuide';

const sections=[
  {key:'overview',label:'Visão geral',description:'Versões, estado da central e navegação temporária.'},
  {key:'engines',label:'Motores',description:'Versões reconhecidas, compatibilidade e preparação de pacotes.'},
  {key:'references',label:'Referências',description:'Histórico de medições de compatibilidade do Inspector.'},
  {key:'recovery',label:'Backup e recuperação',description:'Conferência de cópias cifradas e ferramenta de recuperação.'},
  {key:'diagnostics',label:'Diagnóstico avançado',description:'Inspector e sessões instrumentadas, separados da navegação comum.'},
  {key:'guide',label:'Ajuda',description:'Instruções de uso e limites da beta.'}
] as const;
type Section=typeof sections[number]['key'];

export function SettingsWorkspace({overview,diagnostics,technical=true}:{overview:ReactNode;diagnostics:ReactNode;technical?:boolean}){
  const [selected,setSelected]=useState<Section>('overview');
  const [visited,setVisited]=useState<Section[]>(['overview']);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  function select(key:Section){setSelected(key);setVisited(previous=>previous.includes(key)?previous:[...previous,key]);}
  async function recovery(){
    setBusy(true);setMessage('');
    try{await window.desktop.recovery();setMessage('Ferramenta aberta. A cópia do Studio inclui os dois modos. Encerre as rotinas, os perfis e a central antes de copiar ou restaurar.');}
    catch{setMessage('Não foi possível abrir a ferramenta. Nenhuma cópia foi restaurada.');}
    finally{setBusy(false);}
  }
  // Keep visited panels mounted while switching categories: in-progress downloads,
  // pending imports and comparisons are not lost. No profile opens here.
  return <div className="settings-workspace">
    <nav className="settings-nav" aria-label="Categorias de configurações">{sections.filter(section=>technical||!['references','diagnostics'].includes(section.key)).map(section=><button type="button" key={section.key} aria-pressed={selected===section.key} onClick={()=>select(section.key)}>{section.label}</button>)}</nav>
    <p className="settings-description">{sections.find(section=>section.key===selected)?.description}</p>
    {visited.includes('overview')&&<section hidden={selected!=='overview'} aria-label="Visão geral">{overview}<InstallationHealth/></section>}
    {visited.includes('engines')&&<section hidden={selected!=='engines'} aria-label="Motores"><EngineInventoryPanel/><EnginePackagePanel/></section>}
    {visited.includes('references')&&<section hidden={selected!=='references'} aria-label="Referências"><ReferenceCatalog/><GpuCapabilityCatalog/></section>}
    {visited.includes('recovery')&&<section hidden={selected!=='recovery'} aria-label="Backup e recuperação"><BackupCheckPanel/><button type="button" className="secondary" disabled={busy} onClick={()=>void recovery()}>{busy?'Abrindo…':'Abrir Backup e recuperação'}</button>{message&&<p role="status">{message}</p>}</section>}
    {visited.includes('diagnostics')&&<section hidden={selected!=='diagnostics'} aria-label="Diagnóstico avançado">{diagnostics}</section>}
    {visited.includes('guide')&&<section hidden={selected!=='guide'} aria-label="Ajuda"><WorkspaceGuide/><details className="workspace-guide"><summary>O que ainda depende do Windows ou de outro motor</summary><p>As versões disponíveis são as reconhecidas pelo Gerenciador de motores. O download de um pacote não o instala nem comprova sua compatibilidade.</p><p>As funções de privacidade do Chromium 160 são limitadas às políticas do motor. Confira a configuração antes de abrir; algumas opções exigem o Laboratório. Use o Inspector para identificar a cobertura da medição.</p><p>O catálogo armazena estados das medições, não identidades individuais. Uma avaliação de serviço externo não certifica proteção contra rastreamento ou compatibilidade em todos os sites.</p></details></section>}
  </div>;
}
