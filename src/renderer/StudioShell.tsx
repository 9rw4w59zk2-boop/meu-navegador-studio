import {useEffect,useState,type ReactNode} from 'react';
import type {Runtime} from '../shared/bridge';
import {ProfileList,type NormalSection} from './ProfileList';
import {StudioUpdates} from './StudioWorkspace';
import {AdvancedWorkspace} from './advanced/AdvancedWorkspace';
import {advancedNavigation,type AdvancedSection} from './advanced/navigation';
import './shell.css';

type Mode='normal'|'advanced';
type NavIcon='profiles'|'groups'|'proxy'|'extension'|'settings'|'updates'|'live'|'windows'|'computer'|'hardware'|'image'|'video'|'gallery'|'prompt'|'logs'|'star'|'help'|'server';
const normalNavigation:{section:NormalSection;label:string;icon:NavIcon}[]=[
  {section:'Perfis',label:'Perfis',icon:'profiles'},
  {section:'Grupos',label:'Grupos',icon:'groups'},
  {section:'Biblioteca de proxies',label:'Proxies',icon:'proxy'},
  {section:'Extensões',label:'Extensões',icon:'extension'},
];
const advancedIcons:Record<string,NavIcon>={perfis:'profiles',favoritos:'star',vivo:'live',janelas:'windows',proxies:'proxy',computadores:'computer',hardware:'hardware',imagens:'image',animar:'video',galeria:'gallery',prompts:'prompt',lives:'live','lives-vps':'server',config:'settings',atualizacoes:'updates',sugestoes:'help',logs:'logs'};

export function NavigationIcon({name}:{name:NavIcon}){
  const paths:Record<NavIcon,ReactNode>={
    profiles:<><rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="12" cy="9" r="2.5"/><path d="M7 18v-1a5 5 0 0110 0v1"/></>,
    groups:<><path d="M3 7V5a2 2 0 012-2h5l2 3h7a2 2 0 012 2v11a2 2 0 01-2 2H5a2 2 0 01-2-2V7z"/></>,
    proxy:<><rect x="3" y="3" width="18" height="6" rx="2"/><rect x="3" y="15" width="18" height="6" rx="2"/><path d="M7 6h.01M7 18h.01M12 9v6M11 6h6M11 18h6"/></>,
    extension:<path d="M9 3H5a2 2 0 00-2 2v4h2a3 3 0 010 6H3v4a2 2 0 002 2h4v-2a3 3 0 016 0v2h4a2 2 0 002-2v-4h-2a3 3 0 010-6h2V5a2 2 0 00-2-2h-4v2a3 3 0 01-6 0V3z"/>,
    settings:<><path d="M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1 1-3z"/><circle cx="12" cy="12" r="3"/></>,
    updates:<><path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/></>,
    live:<><rect x="3" y="4" width="18" height="13" rx="3"/><path d="M8 21h8m-4-4v4"/><path d="m10 8 5 3-5 3z"/></>,
    windows:<><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></>,
    computer:<><rect x="2" y="3" width="15" height="12" rx="2"/><path d="M6 19h7m-3-4v4"/><rect x="18" y="10" width="4" height="11" rx="1"/></>,
    hardware:<><rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4m6-4v4M9 18v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4"/><rect x="9" y="9" width="6" height="6" rx="1"/></>,
    image:<><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 5-5 4 4 4-6 5 7"/></>,
    video:<><rect x="3" y="4" width="18" height="16" rx="3"/><path d="m10 8 6 4-6 4z"/></>,
    gallery:<><path d="M7 3h12a2 2 0 012 2v12M3 8a2 2 0 012-2h11a2 2 0 012 2v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><path d="m3 17 5-5 4 4 2-2 4 4"/></>,
    prompt:<><path d="m4 20 2-6L17 3a2 2 0 013 3L9 17l-5 3zm11-15 4 4M4 20h16"/></>,
    logs:<><path d="M6 3h12a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V5a2 2 0 012-2zM8 8h8M8 12h8M8 16h5"/></>,
    star:<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z"/>,
    help:<><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 115 0c0 2-2.5 2-2.5 4m0 3h.01"/></>,
    server:<><rect x="5" y="3" width="14" height="18" rx="3"/><path d="M5 9h14M5 15h14M9 6h.01M9 12h.01M9 18h.01"/></>,
  };
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

export function StudioShell({runtime,children}:{runtime?:Runtime;children:ReactNode}){
  const [mode,setMode]=useState<Mode>('normal');
  const [ready,setReady]=useState(false);
  const [normalSection,setNormalSection]=useState<NormalSection>('Perfis');
  const [advancedSection,setAdvancedSection]=useState<AdvancedSection>('perfis');
  const [visitedAdvanced,setVisitedAdvanced]=useState(false);
  const [updates,setUpdates]=useState(false);
  const [notice,setNotice]=useState('');
  const [counts,setCounts]=useState<{normal:number|null;advanced:number|null}>({normal:null,advanced:null});
  const [countError,setCountError]=useState('');
  const [expandedGroups,setExpandedGroups]=useState<string[]>(['Navegação']);
  const [changing,setChanging]=useState(false);
  const [normalGroups,setNormalGroups]=useState<{name:string;count:number}[]>([]);
  const [normalTotal,setNormalTotal]=useState(0);
  const [normalCurrentGroup,setNormalCurrentGroup]=useState<string|null>(null);
  useEffect(()=>{
    let live=true;
    const refresh=async()=>{
      try{
        const profiles=await window.desktop.profiles.list();
        if(!live)return;
        const counts=new Map<string,number>();
        profiles.forEach(p=>counts.set(p.group||'',(counts.get(p.group||'')??0)+1));
        try{
          const directory=JSON.parse(localStorage.getItem('studio-normal-groups-v1')??'[]');
          if(Array.isArray(directory))directory.forEach((g:unknown)=>{if(typeof g==='string'&&!counts.has(g))counts.set(g,0)});
        }catch{}
        setNormalGroups([...counts].map(([name,count])=>({name,count})).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')));
        setNormalTotal(profiles.length);
      }catch{/* Retain previous count while the profile service restarts. */}
    };
    const stop=window.desktop.profiles.onChange(()=>void refresh());
    void refresh();
    return()=>{live=false;stop();};
  },[]);
  function selectNormalGroup(name:string|null){
    setNormalCurrentGroup(name);
    setNormalSection('Perfis');setUpdates(false);
    window.dispatchEvent(new CustomEvent('studio-normal-group-select',{detail:name}));
  }
  useEffect(()=>{
    let live=true;
    const accept=(next:Mode)=>{if(!live)return;setMode(next);if(next==='advanced')setVisitedAdvanced(true);};
    window.desktop.workspace.current().then(accept).catch(()=>{if(live)setNotice('Não foi possível recuperar o último modo. O catálogo Normal está disponível.');}).finally(()=>{if(live)setReady(true);});
    const stop=window.desktop.workspace.onChange(accept);
    return()=>{live=false;stop();};
  },[]);
  useEffect(()=>{
    let live=true;let revision=0;
    async function refresh(){
      const request=++revision;
      try{
        const data=await window.desktop.workspace.running();
        if(live&&request===revision){setCounts({normal:data.normal,advanced:data.advanced});setCountError(Object.values(data.errors??{}).join(' '));}
      }catch{if(live&&request===revision)setCountError('A contagem de perfis não está disponível.');}
    }
    const a=window.desktop.profiles.onChange(()=>void refresh());
    const b=window.desktop.advancedProfiles.onChange(()=>void refresh());
    void refresh();
    return()=>{live=false;a();b();};
  },[]);
  async function selectMode(next:Mode){
    if(changing||next===mode)return;
    setChanging(true);setNotice('');
    try{
      await window.desktop.workspace.select(next);
      setMode(next);setUpdates(false);if(next==='advanced')setVisitedAdvanced(true);
    }catch{setNotice('Não foi possível trocar de modo. As sessões continuam abertas.');}
    finally{setChanging(false);}
  }
  const advance=(next:AdvancedSection)=>{setAdvancedSection(next);setUpdates(false);const group=advancedNavigation.find(item=>item.key===next)?.group;if(group)setExpandedGroups(previous=>previous.includes(group)?previous:[...previous,group]);};
  const normal=(next:NormalSection)=>{setNormalSection(next);setUpdates(false);};
  const groups=Array.from(new Set(advancedNavigation.filter(n=>n.key!=='atualizacoes'&&n.key!=='config').map(n=>n.group)));
  const total=(counts.normal??0)+(counts.advanced??0);
  return <>
    <div className="app-strip"><img src="./Meu-Navegador.ico" alt=""/><strong>Meu Navegador Studio</strong><small>v{runtime?.app??'…'}</small><span className="strip-mode">{mode==='normal'?'Normal':'Avançado'}</span></div>
    <aside className="sidebar studio-sidebar">
      <div className="wordmark"><img src="./Meu-Navegador.ico" alt=""/><div><strong>Meu Navegador</strong><small>Studio</small></div></div>
      <div className="mode-switch" role="group" aria-label="Modo de trabalho">
        <button type="button" aria-pressed={mode==='normal'} disabled={!ready||changing} onClick={()=>void selectMode('normal')}>Normal</button>
        <button type="button" aria-pressed={mode==='advanced'} disabled={!ready||changing} onClick={()=>void selectMode('advanced')}>Avançado</button>
      </div>
      <nav aria-label="Navegação principal" className="studio-navigation">
        {mode==='normal'?<>
          <button type="button" className={'side-link '+(!updates&&normalSection==='Perfis'?'selected':'')} onClick={()=>selectNormalGroup(null)}><NavigationIcon name="profiles"/><span className="nav-label">Perfis</span><span className="normal-nav-count">{normalTotal}</span></button>
          <div className="normal-group-tree" aria-label="Grupos de perfis">
            <button type="button" className={normalSection==='Perfis'&&normalCurrentGroup===null?'active':''} onClick={()=>selectNormalGroup(null)}>Todos ({normalTotal})</button>
            <button type="button" className={normalSection==='Perfis'&&normalCurrentGroup===''?'active':''} onClick={()=>selectNormalGroup('')}>Sem grupo ({normalGroups.find(g=>g.name==='')?.count??0})</button>
            {normalGroups.filter(g=>g.name).map(g=><button type="button" key={g.name} className={normalSection==='Perfis'&&normalCurrentGroup===g.name?'active':''} title={g.name} onClick={()=>selectNormalGroup(g.name)}>{g.name} ({g.count})</button>)}
            <button type="button" className="normal-tree-create" onClick={()=>normal('Grupos')}>+ Criar grupo</button>
          </div>
          <div className="normal-nav-divider"/>
          <button type="button" className={'side-link '+(!updates&&normalSection==='Biblioteca de proxies'?'selected':'')} onClick={()=>normal('Biblioteca de proxies')}><NavigationIcon name="proxy"/><span className="nav-label">Biblioteca de proxies</span></button>
          <button type="button" className={'side-link '+(!updates&&normalSection==='Extensões'?'selected':'')} onClick={()=>normal('Extensões')}><NavigationIcon name="extension"/><span className="nav-label">Extensões</span></button>
          <button type="button" className={'side-link '+(!updates&&normalSection==='Grupos'?'selected':'')} onClick={()=>normal('Grupos')}><NavigationIcon name="groups"/><span className="nav-label">Gerenciar grupos</span></button>
        </>:groups.map(group=><details className="nav-group" key={group} open={expandedGroups.includes(group)} onToggle={event=>{const opened=event.currentTarget.open;setExpandedGroups(previous=>previous.includes(group)===opened?previous:opened?[...previous,group]:previous.filter(value=>value!==group));}}><summary>{group}</summary><div>{advancedNavigation.filter(item=>item.group===group&&item.key!=='atualizacoes'&&item.key!=='config').map(item=><button type="button" key={item.key} className={'side-link '+(!updates&&advancedSection===item.key?'selected':'')} aria-current={!updates&&advancedSection===item.key?'page':undefined} onClick={()=>advance(item.key)}><NavigationIcon name={advancedIcons[item.key]??'profiles'}/><span className="nav-label">{item.label}</span></button>)}</div></details>)}
      </nav>
      <div className="sidebar-utilities">
        <button type="button" className={'side-link '+(updates?'selected':'')} aria-current={updates?'page':undefined} onClick={()=>setUpdates(true)}><NavigationIcon name="updates"/><span className="nav-label">Atualizações</span></button>
        <button type="button" className={'side-link '+(!updates&&(mode==='normal'?normalSection==='Configurações':advancedSection==='config')?'selected':'')} aria-current={!updates&&(mode==='normal'?normalSection==='Configurações':advancedSection==='config')?'page':undefined} onClick={()=>mode==='normal'?normal('Configurações'):advance('config')}><NavigationIcon name="settings"/><span className="nav-label">Configurações</span></button>
      </div>
      <div className="side-foot" title={countError||undefined}><span className="session-dot" aria-hidden="true"/><div><strong>{total?`${total} ${total===1?'perfil aberto':'perfis abertos'}`:'Seu espaço de trabalho'}</strong><small>Normal {counts.normal??'—'} <span aria-hidden="true">·</span> Avançado {counts.advanced??'—'}</small>{countError&&<small role="status">Contagem parcial</small>}</div></div>
    </aside>
    {notice&&<p role="alert" className="shell-notice">{notice}</p>}
    <div className="mode-surface normal-surface" hidden={mode!=='normal'||updates}>
      {normalSection!=='Perfis'&&<div className="workspace-heading"><div><h1>{normalSection}</h1></div></div>}
      <ProfileList runtime={runtime} section={normalSection} setSection={normal} active={mode==='normal'&&!updates}>{children}</ProfileList>
    </div>
    {visitedAdvanced&&<div className="mode-surface advanced-surface" hidden={mode!=='advanced'}><AdvancedWorkspace section={updates?'atualizacoes':advancedSection} onNavigate={advance}/></div>}
    {updates&&mode==='normal'&&<section className="updates-surface"><div className="workspace-heading"><div><span className="workspace-kicker">MEU NAVEGADOR STUDIO</span><h1>Atualizações</h1><p>Mantenha o Studio atualizado nos seus espaços de trabalho.</p></div></div><StudioUpdates/></section>}
  </>;
}
