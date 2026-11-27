import {StudioHardware,StudioCreation,StudioObs,StudioGallery,StudioUpdates,StudioPrompts,StudioVps,StudioComputers,StudioLocalTests} from './StudioWorkspace';
import {CompatibilityRelease} from './CompatibilityPanel';
import distribution from '../../resources/engine-packages/distribution.json';
import {SettingsWorkspace} from './SettingsWorkspace';
import {ExtensionLibrary} from './ExtensionLibrary';
import {ExtensionReviewPanel} from './MaintenancePanels';
import type {IdentitySettings} from '../shared/identity';
import {normalizeHome} from '../shared/address';
import {normalPolicyNeeds} from '../shared/launch-readiness';
import {validateIdentity} from '../shared/identity';
import type {MediaPolicy} from '../shared/media';
import type {ProxyDraft} from '../shared/proxy';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { Runtime } from '../shared/bridge';
import type { ExtensionChange, ProfileView, Settings } from '../shared/profiles';
import { ProxyEditor } from './ProxyEditor';
import { IdentityEditor } from './IdentityEditor';
import {MediaEditor} from './MediaEditor';
import {defaultWorkspacePreferences,filterProfiles,pageSizes,readWorkspacePreferences,toggleFavorite,workspacePreferenceKey,type EngineFilter,type StatusFilter,type ProfileOrder,type PageSize} from '../shared/workspace-preferences';

import {tabs, tabNames, tabDescriptions, ActionIcon, TabIcon, Card, More, type EditorTab as Tab} from './editor-controls';

const blank: Settings = { name: '', group: '', home: '' };
const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
function message(error: unknown) {
  return error instanceof Error ? error.message.replace(/^.*?Error: /, '') : 'A operação falhou.';
}

function Editor({ profile, initial, runtime, groups, done,openCreated }: { profile: ProfileView | null; initial: Tab; runtime?: Runtime; groups:readonly string[]; openCreated(id:string):void;done(saved?:boolean): void }) {
  const modal = useRef<HTMLDialogElement>(null);
  const [cookies,setCookies]=useState<Awaited<ReturnType<typeof window.desktop.profiles.editableCookies>>>();
  const [extensions,setExtensions]=useState<Awaited<ReturnType<typeof window.desktop.profiles.extensions>>>();
  const [extensionIds,setExtensionIds]=useState<string[]>([]);
  const [cookieFormat,setCookieFormat]=useState<import('../shared/profiles').CookieFormat>('protected');
  const [cookieSearch,setCookieSearch]=useState('');
  const [cookieToken,setCookieToken]=useState(''),[cookieValue,setCookieValue]=useState('');
  const [persistentWhileOpen,setPersistentWhileOpen]=useState(false);
  const cookieScope=profile?.open?(persistentWhileOpen?'livePersistent':'session'):'persistent';
  const [archiveNote,setArchiveNote]=useState('');
  const [tab, setTab] = useState<Tab>(initial);
  const scroll=useRef<HTMLDivElement>(null);
  const edited=useRef(new Set<string>());
  const [savedMessage,setSavedMessage]=useState('');
  useEffect(()=>{scroll.current?.scrollTo(0,0);},[tab]);
  function finish(domain:string,saved?:boolean){
    edited.current.delete(domain);
    if(saved && edited.current.size){setSaving(false);setSavedMessage('Alterações salvas nesta seção.');}
    else done(saved);
  }
  const [managedRelease,setManagedRelease]=useState('');
  const [form, setForm] = useState<Settings>(profile ?? {...blank,engine:runtime?.privacy160?'privacy160':'electron'});
  const identityDraft=useRef<{read():IdentitySettings}>(null);
  const electronIdentityDraft=useRef<{read():IdentitySettings}>(null);
  const mediaDraft=useRef<{read():MediaPolicy}>(null);
  const proxyDraft=useRef<{read():ProxyDraft}>(null);
  const [draftRoute,setDraftRoute]=useState(false);
  const [sharedLock,setSharedLock]=useState(false);
  const view:ProfileView=profile??{...form,engine:form.engine??'electron',id:'',created:0,updated:0,
    open:false,state:'closed',proxy:null,observation:null};
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [readiness,setReadiness]=useState<{needs:string[];source:string;error?:string}>();
  const [checkingReadiness,setCheckingReadiness]=useState(false);
  const readinessRevision=useRef(0);
  function invalidateReadiness(){readinessRevision.current++;setReadiness(undefined);}
  async function checkReadiness(){
    const revision=++readinessRevision.current;
    setCheckingReadiness(true);setReadiness(undefined);
    const source=profile?'Configuração salva (não inclui alterações não salvas)':'Rascunho atual';
    try{
      let identity:IdentitySettings,media:MediaPolicy,route:string;
      if(profile){
        [identity,media]=await Promise.all([window.desktop.profiles.getIdentity(profile.id),window.desktop.profiles.getMedia(profile.id)]);
        route=profile.startupRoute??'manual';
      }else{
        if(!identityDraft.current||!mediaDraft.current||!proxyDraft.current)throw Error('Aguarde o carregamento do editor.');
        identity=validateIdentity(identityDraft.current.read());media=mediaDraft.current.read();route=proxyDraft.current.read().startupRoute??'manual';
      }
      if(revision===readinessRevision.current)setReadiness({needs:normalPolicyNeeds(identity,media,route),source});
    }catch{if(revision===readinessRevision.current)setReadiness({needs:[],source,error:'Não foi possível conferir a configuração. Revise os campos e tente novamente.'});}
    finally{setCheckingReadiness(false);}
  }
  useEffect(() => { modal.current?.showModal(); }, []);
  useEffect(()=>{setCookieFormat('protected');setCookieSearch('');setCookies(undefined);setCookieToken('');setCookieValue('');setArchiveNote('');},[profile?.id,profile?.open,cookieScope]);
  async function loadExtensions(change?:ExtensionChange) {
    if(!profile)return;
    setSaving(true);setError('');
    try{setExtensions(await window.desktop.profiles.extensions(profile.id,change));}
    catch(e){setError(message(e));}finally{setSaving(false);}
  }
  async function save(event: FormEvent,open=false) {
    event.preventDefault();
    setSaving(true);
    try {
      const { name, group, tags, engine, requiredChromium } = form;
      let home: string;
      try { home = normalizeHome(form.home); }
      catch (cause) { setTab('Geral'); throw cause; }
      if (profile) await window.desktop.profiles.edit(profile.id, { name, group, home, tags });
      else {
        if(!name.trim()){setTab('Geral');throw Error('Informe o nome do perfil.');}
        const identity=external?identityDraft.current:electronIdentityDraft.current;
        if(!proxyDraft.current || !identity)throw Error('Aguarde o carregamento do editor.');
        const proxy=proxyDraft.current.read();
        const id=await window.desktop.profiles.create({name,group,tags,home,engine,requiredChromium},{
          identity:identity.read(),proxy,extensionIds:external?extensionIds:undefined,media:external?mediaDraft.current?.read():undefined,sharedLock:external && sharedLock
        });
        done(true);if(open)openCreated(id);return;
      }
      finish('general',true);
    } catch (cause) { setError(message(cause)); setSaving(false); }
  }
  const external=view.engine==='privacy160';
  const identityTab= tab==='Geral' ? external : tab==='Proxy' ? !profile && external :
    external || tab==='Navegador' || tab==='Privacidade e Rede';
  function changeTab(next:Tab){setTab(next);setError('');setSavedMessage('');}
  return <dialog ref={modal} className="profile-editor" data-mode={profile?'edit':'create'} data-step={tabs.indexOf(tab)+1} aria-labelledby="profile-editor-title"
    onCancel={event=>{if(saving)event.preventDefault();else done();}}
    onPasteCapture={()=>setError('')}
    onChangeCapture={event=>{invalidateReadiness();setError('');const area=(event.target as HTMLElement).closest<HTMLElement>('[data-draft]');if(area)edited.current.add(area.dataset.draft!);}}
    onClickCapture={event=>{if((event.target as HTMLElement).closest('.identity-form button[type="button"]:not(.secondary-cancel)'))edited.current.add('identity');invalidateReadiness();}}>
    <div className="editor-head"><div className="profile-avatar" aria-hidden="true">{profile?.name.trim().charAt(0).toUpperCase()||<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0116 0v2z"/></svg>}</div>
      <div><h2 id="profile-editor-title">{profile?.name??'Novo perfil'}</h2>{profile && <small>{(external?'Chromium 160':'Electron')+' · '+(profile.open?'Em execução':'Perfil fechado')}</small>}</div>
      <button type="button" className="editor-close" aria-label="Fechar editor" disabled={saving} onClick={()=>done()}>×</button></div>
    {managedRelease && <section className="editor-panel" style={{gridRow:'2 / -1'}}>
      <button type="button" className="secondary" onClick={()=>setManagedRelease('')}>Voltar ao perfil principal</button>
      <CompatibilityRelease key={managedRelease} releaseId={managedRelease} initialName={form.name} initialHome={form.home}/>
    </section>}
    <div hidden={!!managedRelease} style={managedRelease?undefined:{display:'contents'}}>
    <div role="tablist" aria-orientation="horizontal" aria-label="Seções do perfil" className="editor-nav"
      onKeyDown={e=>{
        if(!['ArrowRight','ArrowLeft','ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
        const items=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
        const i=items.indexOf(document.activeElement as HTMLButtonElement);
        const next=e.key==='Home'?0:e.key==='End'?items.length-1:(i+(['ArrowDown','ArrowRight'].includes(e.key)?1:-1)+items.length)%items.length;
        e.preventDefault();items[next]?.focus();items[next]?.click();
      }}>
      {tabs.map((t,i)=><button type="button" role="tab" id={'profile-tab-'+i} aria-controls="profile-panel" aria-selected={tab===t}
        tabIndex={tab===t?0:-1} disabled={saving} key={t} onClick={()=>changeTab(t)}><span aria-hidden="true" className="step-dot">{i+1}</span>{tabNames[t]}</button>)}
    </div><div className="editor-layout"><aside className="step-intro">
      <div className="step-context">
      {tab==='Geral'?<div className="empty-art" aria-hidden="true"><div/><i>+</i></div>:<div className="step-art"><TabIcon tab={tab}/></div>}
      <h3>{tab==='Geral'?'Detalhes do perfil':tabNames[tab]}</h3><p>{tabDescriptions[tab]}</p></div>

      </aside><div ref={scroll} id="profile-panel" role="tabpanel" aria-labelledby={'profile-tab-'+tabs.indexOf(tab)} className="editor-panel">

      {savedMessage && <p role="status">{savedMessage}</p>}
      <div hidden={tab!=='Proxy'}><ProxyEditor draft={profile?undefined:proxyDraft} routeChanged={setDraftRoute} draftChanged={dirty=>{if(dirty)edited.current.add('proxy');else edited.current.delete('proxy');}} profile={view} done={()=>done()} workingChanged={setSaving}/></div>
      <form hidden={tab!=='Geral'} onSubmit={save} data-draft="general"><Card title="Dados do perfil"><div className="details-grid">
      <label className="wide-field">Nome do perfil<input autoFocus required maxLength={120} value={form.name}
        onChange={e => setForm({ ...form, name: e.target.value })}/></label>
      <label>Grupo (opcional)<input list="saved-profile-groups" maxLength={120} placeholder="Escolher ou criar grupo" value={form.group}
        onChange={e => setForm({ ...form, group: e.target.value })}/><datalist id="saved-profile-groups">{groups.filter(Boolean).map(g=><option value={g} key={g}/>)}</datalist></label>
      <label>Tags<input maxLength={512} placeholder="Ex.: trabalho, marketing, pessoal" value={form.tags??''} onChange={e=>setForm({...form,tags:e.target.value})}/></label>
      {!!form.tags?.trim() && <div className="editor-tags" aria-label="Tags deste perfil">{form.tags.split(',').map(tag=>tag.trim()).filter(Boolean).slice(0,12).map((tag,i)=><span key={i}>{tag}</span>)}</div>}
      <label>Motor do perfil<select disabled={!!profile} value={form.engine ?? 'electron'}
        onChange={e => {if(distribution.releases.some(r=>r.id===e.target.value))setManagedRelease(e.target.value);
          else setForm({ ...form, engine:e.target.value as Settings['engine'], requiredChromium:undefined });}}>
        <option value="electron">Electron {runtime?.electron} · Chromium {runtime?.chromium}</option>
        {runtime?.privacy160 && <option value="privacy160">Chromium 160 · {runtime.privacy160}</option>}
        {profile?.engine==='privacy160' && !runtime?.privacy160 && <option disabled value="privacy160">Chromium 160 indisponível</option>}
        {!profile&&<optgroup label="Pacotes instaláveis · perfis de compatibilidade">
          {distribution.releases.map(r=><option key={r.id} value={r.id}>Chromium {r.version} · {r.sha.slice(0,8)}</option>)}
        </optgroup>}
      </select></label>
      {!profile && runtime && <label>Versão do Chromium<select value={form.requiredChromium??''}
        onChange={e=>setForm({...form,requiredChromium:e.target.value||undefined})}>
        <option value="">Usar a versão instalada do motor</option>
        <option value={form.engine==='privacy160'?runtime.privacy160??'':runtime.chromium}>Instalada · {form.engine==='privacy160'?runtime.privacy160:runtime.chromium}</option>
      </select></label>}
      {!profile && runtime?.privacy160 && <button type="button" className="secondary newest-engine" onClick={()=>{
        const current = runtime.chromium.split('.').map(Number);
        const external = runtime.privacy160!.split('.').map(Number);
        const different = current.findIndex((value,index)=>value!==external[index]);
        const integrated = different>=0 && current[different]>external[different];
        setForm({...form,engine:integrated?'electron':'privacy160',requiredChromium:integrated?runtime.chromium:runtime.privacy160!});
      }}>Selecionar Chromium mais recente</button>}
      {profile && <small>O motor é definido na criação do perfil.</small>}
      {!profile && <small className="engine-note" role="note">Para instalar outra versão, escolha um pacote instalável.</small>}
      <label className="wide-field">Site inicial (opcional)<input type="text" inputMode="url" placeholder="exemplo.com" value={form.home}
        onChange={e => setForm({ ...form, home: e.target.value })}/></label>
      {profile && <small className="uuid">UUID {profile.id}</small>}</div></Card>
      {external && <More label="Conferir configuração antes de abrir">
        <small>Consulta local, sem iniciar o navegador. Não altera as políticas de privacidade.</small>
        <button type="button" className="secondary" disabled={saving||checkingReadiness} onClick={()=>void checkReadiness()}>{checkingReadiness?'Conferindo…':'Conferir configuração'}</button>
        {readiness && <div role="status" className="launch-readiness-result">
          <small>{readiness.source}</small>
          {readiness.error?<p>{readiness.error}</p>:readiness.needs.length?<><p>Estas opções exigem o modo Laboratório:</p><ul>{readiness.needs.map(need=><li key={need}>{need}</li>)}</ul></>:<p>Nenhuma dependência de Laboratório identificada nas opções conferidas.</p>}
          <small>A abertura ainda verifica o motor, a rota, o armazenamento e a restauração de preferências. Esta consulta não é uma garantia de funcionamento ou de privacidade.</small>
        </div>}
      </More>}
      {error && tab==='Geral' && <p role="alert">{error}</p>}
      {profile && <footer><button type="button" className="secondary" disabled={saving} onClick={()=>done()}>Cancelar</button><button disabled={saving}>Salvar perfil</button></footer>}</form>
      {external && tab==='Extensões e Cookies' && <ExtensionLibrary profile={profile?.id} selected={extensionIds} select={setExtensionIds}/>}
      {!profile && external && tab==='Extensões e Cookies' && <div className="new-storage"><Card title="Arquivo de cookies"><p>A sessão começa vazia. Após a criação, a edição oferece exportação e restauração de arquivos protegidos deste perfil.</p></Card></div>}
      {external && tab==='Outros' && <More label="Bloqueio de sessão compartilhada">
        <label><input type="checkbox" checked={profile?!!profile.sharedLock:sharedLock} disabled={saving||view.open}
          onChange={async e=>{const enabled=e.target.checked;if(!profile){setSharedLock(enabled);return;}setSaving(true);setError('');
            try{await window.desktop.profiles.setSharedLock(profile.id,enabled);}catch(e){setError(message(e));}finally{setSaving(false);}
          }}/>Exigir bloqueio compartilhado do UUID</label>
        <small>As estações devem usar a mesma pasta SMB em MEU_NAVEGADOR_LOCK_DIR. A abertura exige acesso exclusivo.</small>
      </More>}
      {profile && external && tab==='Extensões e Cookies' && <><Card title="Extensões do perfil"><small>Gerencie permissões e remoções na página do próprio Chromium. A instalação depende das fontes aceitas pelo motor.</small>
        {([['extensions','Gerenciar ou remover no Chromium'],['extensionStore','Visitar Chrome Web Store'],['loadExtension','Instalar pasta local pelo Chromium…'],['refreshExtensions','Abrir controles de atualização']] as const).map(([section,label])=>
          <button type="button" className="secondary" disabled={saving} key={section} onClick={async()=>{
            setSaving(true);setError('');
            try{await window.desktop.profiles.nativeSettings(profile.id,section);}
            catch(cause){setError(message(cause));}finally{setSaving(false);}
          }}>{label}</button>)}
        {profile.open && <small>Feche o perfil para ativar ou desativar extensões.</small>}
        <button type="button" disabled={saving||profile.open} onClick={()=>loadExtensions()}>Gerenciar extensões instaladas</button>
        {extensions && (extensions.length?<ul>{extensions.map(item=><li key={item.id}>
          {item.name} · {item.version} · {item.enabled?'Ativa':'Desativada'}{' '}
          <button type="button" disabled={saving||profile.open||!item.canChange} onClick={()=>loadExtensions({id:item.id,enabled:!item.enabled})}>
            {item.enabled?'Desativar':'Ativar'}</button>
          <button type="button" disabled={saving} onClick={()=>void window.desktop.profiles.extensionDetails(profile.id,item.id).catch(e=>setError(message(e)))}>Gerenciar ou remover esta extensão no Chromium</button>
          {item.source==='development' && item.enabled && <button type="button" disabled={saving||profile.open||!item.canChange}
            onClick={()=>loadExtensions({id:item.id,reload:true})}>Recarregar da pasta local</button>}
          <details><summary>Origem e permissões</summary><p>Origem no Chromium · {item.source}</p>
            <p>Permissões · {item.permissions.join(', ')||'Nenhuma informada'}</p>
            <p>Sites · {item.hostPermissions.join(', ')||'Nenhum informado'}</p>
            <p>Avisos do Chromium · {item.warnings?.join(' · ')||(item.warnings?'Nenhum aviso':'Consulta indisponível')}</p></details></li>)}</ul>:<p>Nenhuma extensão instalada.</p>)}
      </Card><Card title="Cookies e dados de sites">
        <button type="button" className="secondary" disabled={saving} onClick={async()=>{
          setSaving(true);setError('');
          try{await window.desktop.profiles.nativeSettings(profile.id,'siteData');}catch(e){setError(message(e));}finally{setSaving(false);}
        }}>Abrir dados de sites no Chromium</button>
        {profile.open?<label>Cookies da sessão aberta<select disabled={saving} value={cookieScope}
          onChange={e=>setPersistentWhileOpen(e.target.value==='livePersistent')}>
          <option value="session">Temporários</option><option value="livePersistent">Persistentes</option>
        </select></label>:<p>Cookies persistentes do perfil fechado</p>}
        <label>Formato do arquivo<select value={cookieFormat} disabled={saving||cookieScope==='session'} onChange={e=>setCookieFormat(e.target.value as typeof cookieFormat)}>
          <option value="protected">Backup protegido deste perfil</option><option value="json">JSON</option><option value="netscape">Netscape</option>
          <option value="base64-json">JSON em Base64</option><option value="base64-netscape">Netscape em Base64</option></select></label>
        {cookieFormat!=='protected' && <small>Arquivo legível. Inclui cookies persistentes Secure acessíveis ao site. Netscape omite partições. Atributos adicionais ficam em comentários para restauração nesta central. Feche o perfil para importar.</small>}
        {(['export','import'] as const).map(action=><button type="button" className="secondary" key={action} disabled={saving||(action==='import'&&cookieFormat!=='protected'&&profile.open)} onClick={async()=>{
          setSaving(true);setError('');setArchiveNote('');
          try{const result=await window.desktop.profiles.cookieArchive(profile.id,action,cookieScope,cookieFormat);
            if(result)setArchiveNote((action==='export'?'Exportados':'Restaurados')+' · '+result.count+' · Ignorados · '+result.skipped);}
          catch(e){setError(message(e));}finally{setSaving(false);}
        }}>{cookieFormat==='protected'?(action==='export'?'Exportar cookies protegidos':'Restaurar cookies protegidos'):(action==='export'?'Exportar arquivo…':'Importar arquivo…')}</button>)}
        <More label="Sobre o arquivo de cookies"><small>Escolha um nome novo na exportação. Arquivo cifrado para este UUID e esta conta do Windows. Com o perfil aberto, escolha cookies temporários ou persistentes. Apenas cookies Secure acessíveis ao site são elegíveis, inclusive partições com site superior HTTPS identificável. A restauração preserva valores existentes.</small></More>
        <button type="button" disabled={saving} onClick={async()=>{
          setSaving(true);setCookieValue('');setCookieToken('');setCookies(undefined);setError('');setArchiveNote('');
          try{setCookies(await window.desktop.profiles.editableCookies(profile.id,cookieScope));}
          catch(e){setError(message(e));}finally{setSaving(false);}
        }}>Listar cookies editáveis</button>
        {cookies && (cookies.length ? <fieldset disabled={saving}><legend>Alterar um cookie {cookieScope==='session'?'temporário':'persistente'}</legend>
          <label>Buscar cookie<input type="search" value={cookieSearch} placeholder="Domínio, nome, caminho ou partição" onChange={e=>{setCookieSearch(e.target.value);setCookieToken('');setCookieValue('');}}/></label>
          <label>Cookie do perfil<select value={cookieToken} onChange={e=>{setCookieToken(e.target.value);setCookieValue('');}}>
            <option value="">Selecione</option>{cookies.filter(c=>[c.domain,c.name,c.path,c.partition].some(value=>value?.toLowerCase().includes(cookieSearch.trim().toLowerCase()))).map(c=><option key={c.token} value={c.token}>{c.domain} · {c.path} · {c.name}{c.partition && ` · ${c.partition} (${c.crossSite?"entre sites":"mesmo site"})`}</option>)}</select></label>
          <label>Novo valor do cookie<input type="password" autoComplete="off" maxLength={4096} value={cookieValue}
            onChange={e=>setCookieValue(e.target.value)}/></label>
          <button type="button" disabled={!cookieToken} onClick={async()=>{
            setSaving(true);setError('');setArchiveNote('');
            try{await window.desktop.profiles.changeCookie(profile.id,cookieToken,cookieValue,cookieScope);
              setArchiveNote('Novo valor confirmado pelo Chromium.');}
            catch(e){setError(message(e));}finally{setCookieValue('');setCookieToken('');setCookies(undefined);setSaving(false);}
          }}>Aplicar novo valor do cookie</button>
          <button type="button" disabled={saving||!cookieToken} onClick={async()=>{
            setSaving(true);setError('');setArchiveNote('');
            try{if(await window.desktop.profiles.removeCookie(profile.id,cookieToken,cookieScope)){
              setCookieValue('');setCookieToken('');setCookies(undefined);setArchiveNote('Exclusão confirmada pelo Chromium.');
            }}catch(e){setError(message(e));}finally{setSaving(false);}
          }}>Excluir cookie selecionado…</button>
        </fieldset>:<p>Nenhum cookie editável neste perfil.</p>)}
        {archiveNote && <p role="status">{archiveNote}</p>}
        </Card></>}
      {!external && ['Hardware e Fingerprint','Extensões e Cookies','Outros'].includes(tab) && <p className="hint">Esta seção exige um perfil Chromium 160.</p>}
      {(profile?[view.engine]:['electron','privacy160'] as const).map(engine=><div key={engine} hidden={!identityTab||engine!==view.engine} data-draft="identity">
        <IdentityEditor draft={profile?undefined:engine==='privacy160'?identityDraft:electronIdentityDraft}
          proxied={profile?!!profile.proxy:draftRoute} tab={engine===view.engine?tab:'Geral'} installedVersion={engine==='privacy160'?runtime?.privacy160:runtime?.chromium}
          generatorLimits={runtime?.generatorLimits} profile={engine===view.engine?view:{...view,engine}} done={saved=>finish('identity',saved)} workingChanged={setSaving}/></div>)}
      {(external||!profile) && <div hidden={!external || tab!=='Privacidade e Rede'} data-draft="media"><More label="Câmera e microfone">
        <MediaEditor profile={view} draft={profile?undefined:mediaDraft} done={saved=>finish('media',saved)} workingChanged={setSaving}/></More></div>}
      {error && tab!=='Geral' && <p role="alert">{error}</p>}
    </div></div>{!profile && <footer className="create-actions" data-last={tab===tabs[tabs.length-1]}>
      <button type="button" className="step-cancel" disabled={saving} onClick={()=>done()}>Cancelar</button>
      {tabs.indexOf(tab)>0 && <button type="button" className="step-back" disabled={saving} onClick={()=>changeTab(tabs[tabs.indexOf(tab)-1])}>← Voltar</button>}
      <button type="button" disabled={saving} className="secondary create-only" onClick={event=>save(event)}>Criar</button>
      <button type="button" disabled={saving} className="secondary create-open" onClick={event=>save(event,true)}>{saving?'Criando…':'Criar e abrir'}</button>
      {tabs.indexOf(tab)<tabs.length-1 && <button type="button" className="step-next" disabled={saving} onClick={()=>changeTab(tabs[tabs.indexOf(tab)+1])}>Próximo →</button>}
    </footer>}</div></dialog>;
}


export function ProfileList({runtime,children}: {runtime?:Runtime;children:ReactNode}) {
  const [profiles,setProfiles]=useState<ProfileView[]>([]);
  const [loaded,setLoaded]=useState(false);
  const [search,setSearch]=useState('');
  const [group,setGroup]=useState<string|null>(null);
  const sections=['Perfis','Grupos','Biblioteca de proxies','Extensões','Hardware','Criação','Galeria','OBS','Prompts','Lives VPS','Computadores','Testes locais','Atualizações','Configurações'] as const;
  const [section,setSection]=useState<typeof sections[number]>('Perfis');
  const [diagnosticProfile,setDiagnosticProfile]=useState('');
  const [extensionSearch,setExtensionSearch]=useState('');
  const [stateFilter,setStateFilter]=useState<StatusFilter>('');
  const [engineFilter,setEngineFilter]=useState<EngineFilter>('');
  const [favoritesOnly,setFavoritesOnly]=useState(false);
  const [preferences,setPreferences]=useState(()=>{try{return readWorkspacePreferences(JSON.parse(localStorage.getItem(workspacePreferenceKey)??'null'));}catch{return defaultWorkspacePreferences();}});
  const [preferencesError,setPreferencesError]=useState(false);
  const searchRef=useRef<HTMLInputElement>(null);
  const [library,setLibrary]=useState<Awaited<ReturnType<typeof window.desktop.profiles.proxyLibrary>>>([]);
  const [page,setPage]=useState(0);
  const [editor,setEditor]=useState<{id:string|null;tab:Tab}>();
  const [busy,setBusy]=useState<Set<string>>(new Set());
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const api=window.desktop.profiles;
  useEffect(()=>{try{localStorage.setItem(workspacePreferenceKey,JSON.stringify(preferences));setPreferencesError(false);}catch{setPreferencesError(true);}},[preferences]);
  useEffect(()=>{const handle=(event:KeyboardEvent)=>{
    if(editor||event.repeat||event.altKey||!(event.ctrlKey||event.metaKey)||event.shiftKey||event.defaultPrevented)return;
    if(event.key.toLowerCase()==='k'){event.preventDefault();setSection('Perfis');requestAnimationFrame(()=>searchRef.current?.focus());}
    if(event.key.toLowerCase()==='n'&&runtime){event.preventDefault();setEditor({id:null,tab:'Geral'});}
  };window.addEventListener('keydown',handle);return()=>window.removeEventListener('keydown',handle);},[editor,runtime]);
  useEffect(()=>{
    let revision=0;
    async function refresh(){
      const n=++revision;
      try { const rows=await api.list(); if(n===revision){setProfiles(rows);setLoaded(true);} }
      catch(err){ if(n===revision) setError(message(err)); }
    }
    const unsubscribe=api.onChange(refresh); void refresh();
    return ()=>{revision++;unsubscribe();};
  },[api]);
  async function act(id:string, action:()=>Promise<unknown>){
    setBusy(prev=>new Set(prev).add(id));setError('');setNotice('');
    try{await action();}catch(err){setError(message(err));}
    finally{setBusy(prev=>{const next=new Set(prev);next.delete(id);return next;});}
  }
  useEffect(()=>{
    let active=true;
    if(section==='Biblioteca de proxies') api.proxyLibrary().then(items=>{if(active)setLibrary(items);}).catch(err=>{if(active)setError(message(err));});
    return ()=>{active=false;};
  },[section,api,editor]);
  useEffect(()=>{if(loaded&&editor?.id&& !profiles.some(p=>p.id===editor.id)){setEditor(undefined);setNotice('O perfil selecionado não está mais disponível neste catálogo.');}},[loaded,editor,profiles]);
  const groups=new Map<string,number>();
  profiles.forEach(p=>groups.set(p.group,(groups.get(p.group) ?? 0)+1));
  const activeGroup=group!==null && groups.has(group)?group:null;
  const result=filterProfiles(profiles,{group:activeGroup,search,status:stateFilter,engine:engineFilter,favoritesOnly},preferences);
  const pageSize=preferences.pageSize;
  const pages=Math.max(1,Math.ceil(result.length/pageSize)),current=Math.min(page,pages-1);
  const favoriteIds=new Set(preferences.favorites);
  const favoriteCount=profiles.filter(p=>favoriteIds.has(p.id)).length;
  function resetFilters(){setSearch('');setStateFilter('');setEngineFilter('');setFavoritesOnly(false);setGroup(null);setPage(0);}
  const countOpen=profiles.filter(p=>p.state==='open').length;
  function edit(id:string|null,tab:Tab='Geral'){setEditor({id,tab});}
  function filter(value:string|null){setGroup(value);setPage(0);setSection('Perfis');}
  const groupNames=[...groups.keys()].sort(collator.compare);
  const extensionProfiles=profiles.filter(p=>p.engine==='privacy160');
  const visibleExtensionProfiles=extensionProfiles.filter(p=>[p.name,p.group].join(' ').toLocaleLowerCase('pt-BR').includes(extensionSearch.trim().toLocaleLowerCase('pt-BR')));
  const diagnostic=profiles.find(p=>p.id===diagnosticProfile);
  const diagnosticBusy=!!diagnostic&&(busy.has(diagnostic.id)||diagnostic.state==='starting'||diagnostic.state==='closing'||(diagnostic.engine==='privacy160'&&!runtime?.privacy160));
  const diagnosticPanel=<div className="advanced-diagnostics"><h2>Diagnóstico avançado</h2><p>Ferramentas opcionais de desenvolvimento. Abrir em modo de diagnóstico inicia uma sessão instrumentada; a abertura comum permanece separada.</p>
    <label>Perfil<select value={diagnostic?.id??''} onChange={e=>setDiagnosticProfile(e.target.value)}><option value="">Selecione um perfil</option>{profiles.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    <div className="diagnostic-actions"><button type="button" className="secondary" disabled={!diagnostic||diagnosticBusy||diagnostic.open||diagnostic.engine!=='privacy160'} onClick={()=>{if(diagnostic)void act(diagnostic.id,()=>api.openLaboratory(diagnostic.id));}}><ActionIcon name="lab"/> Abrir em Laboratório (CDP)</button>
    <button type="button" className="secondary" disabled={!diagnostic||diagnosticBusy} onClick={()=>{if(diagnostic)void act(diagnostic.id,async()=>{if(diagnostic.launchMode==='normal')setNotice('Abra este endereço na janela de '+diagnostic.name+' para medir a sessão normal: '+await api.normalInspector(diagnostic.id));else await api.inspect(diagnostic.id);});}}><ActionIcon name="inspect"/> Inspector</button>
    {diagnostic?.open&&<button type="button" className="secondary" disabled={diagnosticBusy} onClick={()=>void act(diagnostic.id,()=>api.close(diagnostic.id))}>Fechar perfil</button>}</div></div>;
  const navigationIcons:Tab[]=['Geral','Navegador','Proxy','Extensões e Cookies','Outros'];
  return <><div className="app-strip"><i className="orbit-mark" aria-hidden="true"/><strong>Meu Navegador Studio</strong>{runtime && <small>v{runtime.app}</small>}</div><aside className="sidebar"><div className="wordmark"><i className="orbit-mark" aria-hidden="true"/><div><strong>Meu Navegador Studio</strong><small>Perfis e navegação privada</small></div></div>
    <nav aria-label="Navegação principal">{sections.map((item,i)=><button key={item} className={'side-link '+(section===item?'selected':'')}
      aria-current={section===item?'page':undefined} onClick={()=>{setSection(item);setError('');setNotice('');if(item==='Perfis')filter(null);}}>
       {item==='Testes locais'?<span aria-hidden="true">▦</span>:item==='Prompts'?<span aria-hidden="true">✎</span>:item==='Lives VPS'?<span aria-hidden="true">◉</span>:item==='Computadores'?<span aria-hidden="true">▣</span>:item==='Atualizações'?<span aria-hidden="true">↓</span>:item==='Galeria'?<span aria-hidden="true">▧</span>:item==='OBS'?<span aria-hidden="true">◉</span>:item==='Hardware'?<span aria-hidden="true">▥</span>:item==='Criação'?<span aria-hidden="true">✦</span>:item==='Grupos'?<ActionIcon name="group"/>:item==='Configurações'?<ActionIcon name="settings"/>:<TabIcon tab={navigationIcons[i]}/>} {item}{item==='Perfis' && <span>{profiles.length}</span>}</button>)}</nav>
    <div className="side-foot"><i className="side-avatar" aria-hidden="true">MN</i><div><strong>Espaço de trabalho local</strong><small>Versão {runtime?.app??'…'}</small></div></div></aside>
    <section className="profiles" data-section={section}>{section==='Perfis' ? <h1 className="catalog-accessible-title">Perfis de navegação</h1> : <div className="catalog-overview"><h1>{section}</h1></div>}<header className="catalog-head">
      {section==='Perfis' ? <nav className="group-tabs" aria-label="Filtros por grupo"><button aria-pressed={activeGroup===null} onClick={()=>filter(null)}>Todos os perfis</button>
    <button onClick={()=>setSection('Grupos')}>Meus grupos</button>
        {groupNames.map(g=><button key={g} aria-pressed={activeGroup===g} onClick={()=>filter(g)}>{g||'Sem grupo'}</button>)}</nav> : <p className="section-nav-note">{section==='Grupos'?'Organize os perfis por projeto.':section==='Biblioteca de proxies'?'Endereços e rotas dos seus perfis.':section==='Extensões'?'Acesso às extensões de cada perfil.':section==='Hardware'?'Recursos do computador.':section==='Criação'?'Produção de imagens e vídeos.':section==='Galeria'?'Mídia salva localmente.':section==='OBS'?'Monitoramento de suas transmissões.':section==='Prompts'?'Composição de prompts.':section==='Lives VPS'?'Estado das suas lives.':section==='Computadores'?'Acesso remoto autorizado.':section==='Testes locais'?'Janelas de demonstração isoladas.':section==='Atualizações'?'Versões e instalação do Studio.':'Preferências e recuperação da central.'}</p>}
      {section==='Perfis' && <button className="primary-action" disabled={!runtime} onClick={()=>edit(null)}><span aria-hidden="true" className="action-plus">+</span> Novo perfil</button>}
    </header>
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    {section==='Hardware' && <StudioHardware/>}
    {section==='Atualizações' && <StudioUpdates/>}
    {section==='Galeria' && <StudioGallery/>}
    {section==='OBS' && <StudioObs/>}
    {section==='Prompts' && <StudioPrompts/>}
    {section==='Lives VPS' && <StudioVps/>}
    {section==='Computadores' && <StudioComputers/>}
    {section==='Testes locais' && <StudioLocalTests/>}
    <div hidden={section!=='Criação'}><StudioCreation/></div>
    {section==='Configurações' && <div className="utility-pane settings-container"><SettingsWorkspace overview={children} diagnostics={diagnosticPanel}/></div>}
    {section==='Grupos' && <div className="tile-list">{groupNames.map(g=><button key={g} onClick={()=>filter(g)}><TabIcon tab="Navegador"/><strong>{g || 'Sem grupo'}</strong><small>{groups.get(g)} perfis</small></button>)}{!groups.size && <p>Defina o grupo em Detalhes ao criar um perfil.</p>}</div>}
    {section==='Biblioteca de proxies' && <div className="utility-pane"><h2>Endereços salvos</h2>{!library.length && <p>Guarde um endereço pela aba Proxy de um perfil.</p>}{library.map(p=><p key={p.scheme+p.host+p.port}>{p.scheme.toUpperCase()} · {p.host}:{p.port}</p>)}
    <h2>Configurar por perfil</h2><div className="tile-list">{profiles.map(p=><button key={p.id} onClick={()=>edit(p.id,'Proxy')}><TabIcon tab="Proxy"/><strong>{p.name}</strong><small>{p.proxy?.scheme.toUpperCase()??'Sem proxy'}</small></button>)}</div></div>}
    {section==='Extensões' && <div className="utility-pane"><ExtensionReviewPanel/><h2>Extensões por perfil Chromium 160</h2><p>Selecione um perfil para administrar suas extensões e cookies. Nenhum perfil será aberto por esta lista.</p><label>Buscar perfil<input type="search" placeholder="Nome ou grupo" value={extensionSearch} onChange={e=>setExtensionSearch(e.target.value)}/></label><div className="tile-list">{visibleExtensionProfiles.map(p=><button key={p.id} onClick={()=>edit(p.id,'Extensões e Cookies')}><TabIcon tab="Extensões e Cookies"/><strong>{p.name}</strong><small>{p.group||'Sem grupo'} · {p.open?'Aberto':'Gerenciar'}</small></button>)}</div>{!extensionProfiles.length && <p>Crie um perfil Chromium 160 para gerenciar suas extensões.</p>}{extensionProfiles.length>0&&!visibleExtensionProfiles.length&&<p>Nenhum perfil corresponde à busca.</p>}</div>}
    {section==='Perfis' && <>
    <div className="catalog"><div className="filters"><label className="search-box"><i aria-hidden="true"/><input ref={searchRef} aria-label="Pesquisar perfis" title="Atalho: Ctrl+K" type="search" placeholder="Buscar perfis…" value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}}/></label>
    <details className="filter-menu"><summary><ActionIcon name="filter"/> Filtros e visualização <span aria-hidden="true">⌄</span></summary><div className="filter-popover"><label className="filter-control"><ActionIcon name="filter"/><select aria-label="Filtrar por status" value={stateFilter} onChange={e=>{setStateFilter(e.target.value as StatusFilter);setPage(0);}}><option value="">Todos os status</option>{Object.entries({open:'Abertos',closed:'Fechados',starting:'Iniciando',closing:'Encerrando',error:'Com erro'}).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    <label className="filter-control"><ActionIcon name="sort"/><select aria-label="Ordenar perfis" value={preferences.order} onChange={e=>{setPreferences(p=>({...p,order:e.target.value as ProfileOrder}));setPage(0);}}><option value="name">Nome (A–Z)</option><option value="group">Grupo (A–Z)</option><option value="created">Mais recentes</option><option value="updated">Última edição</option></select></label>
    <div className="workspace-view-tools"><button type="button" className="view-favorite" aria-pressed={favoritesOnly} onClick={()=>{setFavoritesOnly(v=>!v);setPage(0);}}><span aria-hidden="true">★</span> Favoritos ({favoriteCount})</button>
    <label>Motor<select aria-label="Filtrar por motor" value={engineFilter} onChange={e=>{setEngineFilter(e.target.value as EngineFilter);setPage(0);}}><option value="">Todos</option><option value="privacy160">Chromium 160</option><option value="electron">Electron</option></select></label>
    <label>Por página<select aria-label="Perfis por página" value={pageSize} onChange={e=>{setPreferences(p=>({...p,pageSize:Number(e.target.value) as PageSize}));setPage(0);}}>{pageSizes.map(n=><option key={n} value={n}>{n}</option>)}</select></label>
    <label className="favorites-first"><input type="checkbox" checked={preferences.favoritesFirst} onChange={e=>{setPreferences(p=>({...p,favoritesFirst:e.target.checked}));setPage(0);}}/> Favoritos primeiro</label>
    <button type="button" className="secondary" onClick={resetFilters}>Limpar filtros</button></div></div></details></div>
    {preferencesError&&<p role="status">Preferências não puderam ser salvas neste ambiente. As mudanças valem apenas nesta sessão.</p>}
    <div className="registry"><table><thead><tr>{['Nome','Proxy','Grupo','Tags','Status','Versão do navegador','Última edição','Ações'].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
    <tbody>{result.slice(current*pageSize,(current+1)*pageSize).map(p=>{
      const disabled=busy.has(p.id) || p.state==='starting' || p.state==='closing';
      const unavailable=p.engine==='privacy160' && !runtime?.privacy160;
      return <tr key={p.id} aria-label={p.name}>
        <th scope="row"><div className="profile-name"><button type="button" className="favorite-star" aria-label={favoriteIds.has(p.id)?`Retirar ${p.name} dos favoritos`:`Adicionar ${p.name} aos favoritos`} aria-pressed={favoriteIds.has(p.id)} title={favoriteIds.has(p.id)?'Retirar dos favoritos':'Adicionar aos favoritos'} onClick={()=>setPreferences(pref=>toggleFavorite(pref,p.id))}>{favoriteIds.has(p.id)?'★':'☆'}</button><i aria-hidden="true">{p.name.charAt(0).toUpperCase()}</i><div><strong>{p.name}</strong>
        <button className="identity-link" disabled={disabled} aria-label="Identidade" onClick={()=>edit(p.id,p.engine==='privacy160'?'Hardware e Fingerprint':'Navegador')}>{p.observation?'Identidade medida':'Identidade pendente'}</button></div></div>{p.problem && <small className="danger">{p.problem}</small>}</th>
        <td><button className="cell" disabled={disabled} aria-label="Proxy" onClick={()=>edit(p.id,'Proxy')} title={p.proxy?.error}>{!p.proxy?'Sem proxy':p.proxy.error?'Com erro':p.proxy.scheme.toUpperCase()}</button></td>
        <td>{p.group||'Sem grupo'}</td><td className="tags">{p.tags?p.tags.split(', ').map(t=><span key={t}>{t}</span>):'—'}</td>
        <td><span className={'badge '+p.state}>{{open:'Aberto',closed:'Fechado',starting:'Iniciando',closing:'Encerrando',error:'Erro'}[p.state]}{p.open && p.launchMode?(p.launchMode==='normal'?' · Normal':' · Diagnóstico'):''}</span></td>
        <td>{p.engine==='privacy160'?'Chromium 160':'Electron'}<small>{p.engine==='privacy160'?p.engineVersion??runtime?.privacy160??'Indisponível':runtime?.chromium}</small></td>
        <td><time dateTime={new Date(p.updated).toISOString()} title={new Date(p.updated).toLocaleString('pt-BR')}>{new Date(p.updated).toLocaleDateString('pt-BR',{day:'2-digit',month:'short'})}</time></td>
        <td><div className="row-actions"><button disabled={disabled || (!p.open && unavailable)} onClick={()=>act(p.id,()=>p.open ? api.close(p.id) : api.openNormal(p.id))}>{p.open ? 'Fechar' : 'Abrir'}</button>
        <button className="tool" disabled={disabled} title="Editar" aria-label="Editar" onClick={()=>edit(p.id)}><ActionIcon name="edit"/></button>
        <button className="tool" disabled={disabled} title="Duplicar" aria-label="Duplicar" onClick={()=>act(p.id,async()=>{await api.duplicate(p.id);setNotice('Perfil duplicado.');})}><ActionIcon name="copy"/></button>
        <button className="tool danger" disabled={disabled || p.open} title="Excluir" aria-label="Excluir" onClick={()=>act(p.id,async()=>{if(await api.remove(p.id)) setNotice('Perfil excluído.');})}><ActionIcon name="remove"/></button></div></td></tr>;
    })}</tbody></table>{!result.length && <div className="empty"><div className="empty-art" aria-hidden="true"><div/><i>+</i></div><h2>{!loaded?(error?'Catálogo indisponível':'Carregando perfis…'):profiles.length?'Nenhum perfil encontrado':'Nenhum perfil de navegador ainda'}</h2>
    <p>{profiles.length?'Revise a busca e os filtros selecionados.':'Crie seu primeiro perfil para navegar com sessões independentes, proxy e preferências personalizadas.'}</p>
    {loaded && !!profiles.length && <button type="button" className="secondary" onClick={resetFilters}>Limpar filtros</button>}{loaded && !profiles.length && <><button className="primary-action" disabled={!runtime} onClick={()=>edit(null)}>+ Criar primeiro perfil</button><div className="empty-features"><span><TabIcon tab="Geral"/>Perfis separados</span><span><TabIcon tab="Proxy"/>Suporte a proxies</span><span><TabIcon tab="Privacidade e Rede"/>Controles de privacidade</span></div></>}</div>}</div></div>
    {loaded && profiles.length>0 && <p className="catalog-count">{result.length} de {profiles.length} {profiles.length===1?'perfil':'perfis'} · {countOpen} em execução</p>}
    {pages>1 && <nav aria-label="Páginas"><button disabled={!current} onClick={()=>setPage(current-1)}>Anterior</button>{current+1} de {pages}<button disabled={current+1===pages} onClick={()=>setPage(current+1)}>Próxima</button></nav>}</>}
    {editor && (editor.id===null || profiles.some(p=>p.id===editor.id)) && <Editor groups={groupNames} openCreated={id=>void act(id,()=>api.openNormal(id))} profile={profiles.find(p=>p.id===editor.id) ?? null} runtime={runtime} initial={editor.tab}
      done={saved=>{setEditor(undefined);if(saved)setNotice('Configuração salva.');}}/>}
    </section></>;
}
