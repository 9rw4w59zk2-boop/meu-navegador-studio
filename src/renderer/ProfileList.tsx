import './profile-delete.css';
import './profile-list-polish.css';
import {FingerprintCatalog} from './FingerprintCatalog';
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
  const [catalog,setCatalog]=useState<import('../shared/fingerprint-pool').CatalogChoice>();
  const [manualFields,setManualFields]=useState<import('../shared/fingerprint-pool').ManualFieldPlan>();
  const [chosenFingerprint,setChosenFingerprint]=useState<string|undefined>(profile?.catalogReference);
  const [form, setForm] = useState<Settings>(profile ?? {...blank,engine:'privacy160'});
  const identityDraft=useRef<{read():IdentitySettings}>(null);
  const electronIdentityDraft=useRef<{read():IdentitySettings}>(null);
  const mediaDraft=useRef<{read():MediaPolicy;apply(value:MediaPolicy):void}>(null);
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
        if(external&&catalog?.mode==='manual'&&(!manualFields?.limits||!catalog.id)){
          setTab('Geral');throw Error(manualFields?.issues.join(' · ') || 'Selecione um registro com limites individuais disponíveis.');
        }
        const proxy=proxyDraft.current.read();
        const id=await window.desktop.profiles.create({name,group,tags,home,engine,requiredChromium},{
          identity:identity.read(),catalog:external?catalog:undefined,proxy,extensionIds:external?extensionIds:undefined,media:external?mediaDraft.current?.read():undefined,sharedLock:external && sharedLock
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
    <div style={{display:'contents'}}>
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
      <label>Motor do perfil<select disabled={!!profile} value={form.engine??'privacy160'} onChange={()=>{}}>
        {profile?.engine==='electron' ? <option value="electron">Electron · perfil legado</option>
          : <option value="privacy160">Chromium 160.0.8176.0</option>}
      </select></label>
      {!profile && runtime && !runtime.privacy160 && <small>Instale o Chromium 160 em Configurações antes de abrir o perfil.</small>}
      {!profile&&external&&<FingerprintCatalog engine="primary" choice={catalog} individual onChange={(choice,plan)=>{setCatalog(choice);setManualFields(plan);invalidateReadiness();}}/>}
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
        {profile&&external&&tab==='Hardware e Fingerprint'&&<Card title="Fingerprint do catálogo">
          <FingerprintCatalog engine="primary" choice={catalog} individual onChange={(choice,plan)=>{setCatalog(choice);setManualFields(plan);invalidateReadiness();}}/>
      {profile&&external&&<div className="fingerprint-existing-edit" role="group" aria-label="Fingerprint salvo do perfil">
        <small>Fingerprint atribuído: <strong>{chosenFingerprint??'Nenhum'}</strong></small>
        <small>É possível substituir a referência do catálogo sem apagar cookies, sessões nem proxy. Feche o navegador antes de aplicar.</small>
        <button type="button" className="secondary" disabled={saving||profile.open||!catalog||(catalog.mode==='manual'&&(!catalog.id||!!manualFields?.issues.length))}
          onClick={async()=>{
            setSaving(true);setError('');
            try{
              const id=await window.desktop.profiles.replaceCatalog(profile.id,catalog!);
              setChosenFingerprint(id);setCatalog(undefined);setManualFields(undefined);
              setSavedMessage('Fingerprint '+id+' salvo. Reabra o perfil para usar a nova referência.');
            }catch(err){setError(message(err));}finally{setSaving(false);}
          }}>Aplicar novo fingerprint</button>
        {profile.open&&<small>Feche o perfil e o Inspector antes de mudar o fingerprint.</small>}
      </div>}
        </Card>}
        <IdentityEditor key={profile?profile.id+':'+(chosenFingerprint??'nenhum'):engine} applyMedia={value=>mediaDraft.current?.apply(value)} catalogLimits={!profile&&external&&engine==='privacy160'&&catalog?.mode==='manual'?manualFields?.limits:undefined} draft={profile?undefined:engine==='privacy160'?identityDraft:electronIdentityDraft}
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


export type NormalSection = 'Perfis' | 'Grupos' | 'Biblioteca de proxies' | 'Extensões' | 'Configurações';

export function ProfileList({runtime,children,section,setSection,active=true}: {runtime?:Runtime;children:ReactNode;section:NormalSection;setSection(section:NormalSection):void;active?:boolean}) {
  const [profiles,setProfiles]=useState<ProfileView[]>([]);
  const [loaded,setLoaded]=useState(false);
  const [search,setSearch]=useState('');
  const [group,setGroup]=useState<string|null>(null);
  useEffect(()=>{
    const handle=(event:Event)=>{setGroup((event as CustomEvent<string|null>).detail??null);setSection('Perfis');setPage(0);};
    window.addEventListener('studio-normal-group-select',handle);
    return()=>window.removeEventListener('studio-normal-group-select',handle);
  },[setSection]);
  const [normalView,setNormalView]=useState<'table'|'cards'>(()=>{
    try{return localStorage.getItem('studio-normal-view-v1')==='cards'?'cards':'table';}catch{return 'table';}
  });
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
  const [importing,setImporting]=useState(false);
  const [selectedIds,setSelectedIds]=useState<Set<string>>(new Set());
  const [deleteTargets,setDeleteTargets]=useState<string[]|null>(null);
  const [deleting,setDeleting]=useState(false);
  const [assigningMissing,setAssigningMissing]=useState(false);
  const [groupDestination,setGroupDestination]=useState('');
  const [groupTargetIds,setGroupTargetIds]=useState<string[]|null>(null);
  const [groupMoving,setGroupMoving]=useState(false);
  const [groupDirectory,setGroupDirectory]=useState<string[]>(()=>{try{const value=JSON.parse(localStorage.getItem('studio-normal-groups-v1')??'[]');return Array.isArray(value)?value.filter((v):v is string=>typeof v==='string'&&v.length>0):[];}catch{return [];}});
  const [newGroupName,setNewGroupName]=useState('');
  const [batchWorking,setBatchWorking]=useState(false);
  const [shownProxies,setShownProxies]=useState<Record<string,{username:string;password:string}>>({});
  const [revealingProxy,setRevealingProxy]=useState<string|null>(null);
  const api=window.desktop.profiles;
  useEffect(()=>{try{localStorage.setItem('studio-normal-view-v1',normalView);}catch{}},[normalView]);
  useEffect(()=>{try{localStorage.setItem(workspacePreferenceKey,JSON.stringify(preferences));setPreferencesError(false);}catch{setPreferencesError(true);}},[preferences]);
  useEffect(()=>{const handle=(event:KeyboardEvent)=>{
    if(!active||editor||event.repeat||event.altKey||!(event.ctrlKey||event.metaKey)||event.shiftKey||event.defaultPrevented)return;
    if(event.key.toLowerCase()==='k'){event.preventDefault();setSection('Perfis');requestAnimationFrame(()=>searchRef.current?.focus());}
    if(event.key.toLowerCase()==='n'&&runtime){event.preventDefault();setEditor({id:null,tab:'Geral'});}
  };window.addEventListener('keydown',handle);return()=>window.removeEventListener('keydown',handle);},[active,editor,runtime,setSection]);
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
  for(const g of groupDirectory)groups.set(g,0);
  profiles.forEach(p=>groups.set(p.group,(groups.get(p.group) ?? 0)+1));
  useEffect(()=>{try{localStorage.setItem('studio-normal-groups-v1',JSON.stringify(groupDirectory));}catch{}},[groupDirectory]);
  const activeGroup=group!==null && groups.has(group)?group:null;
  const result=filterProfiles(profiles,{group:activeGroup,search,status:stateFilter,engine:engineFilter,favoritesOnly},preferences);
  const selectedProfiles=profiles.filter(p=>selectedIds.has(p.id));
  function openMoveDialog(ids:string[]){setGroupTargetIds(ids);setGroupDestination('');setError('');}
  async function moveToGroup(ids:string[],destination:string){
    if(groupMoving)return;
    const target=destination.trim();
    if(target.length>120){setError('O nome do grupo deve ter até 120 caracteres.');return;}
    setGroupMoving(true);setError('');setNotice('');
    let changed=0;const failures:string[]=[];
    for(const id of ids){
      const p=profiles.find(item=>item.id===id);
      if(!p||p.group===target)continue;
      try{await api.edit(p.id,{name:p.name,group:target,home:p.home,tags:p.tags});changed++;}
      catch(err){failures.push(p.name+': '+message(err));}
    }
    if(target&&changed)setGroupDirectory(previous=>previous.includes(target)?previous:[...previous,target]);
    if(changed)setNotice(changed+' perfil(is) movido(s) para '+(target||'Sem grupo')+'.');
    if(failures.length)setError('Falha em: '+failures.slice(0,5).join(' | '));
    setGroupMoving(false);
    setGroupTargetIds(null);
  }
  async function batchSession(action:'open'|'close'){
    if(batchWorking)return;
    const targets=selectedProfiles.filter(p=>action==='open'?!p.open&&p.state==='closed'&&p.engine==='privacy160'&&!!runtime?.privacy160:p.open&&p.state==='open');
    setBatchWorking(true);setError('');setNotice('');
    let completed=0;const failed:string[]=[];
    for(const p of targets){
      setBusy(previous=>new Set(previous).add(p.id));
      try{if(action==='open')await api.openNormal(p.id);else await api.close(p.id);completed++;}
      catch(err){failed.push(p.name+': '+message(err));}
      finally{setBusy(previous=>{const next=new Set(previous);next.delete(p.id);return next;});}
    }
    setBatchWorking(false);
    setNotice(completed+' perfil(is) '+(action==='open'?'aberto(s)':'fechado(s)')+'.');
    if(failed.length)setError('Não foi possível '+(action==='open'?'abrir':'fechar')+': '+failed.slice(0,5).join(' | '));
  }
  function createGroup(){
    const name=newGroupName.trim();
    if(!name||name.length>120){setError('Informe um nome entre 1 e 120 caracteres.');return;}
    if([...groups.keys()].some(g=>g.toLocaleLowerCase('pt-BR')===name.toLocaleLowerCase('pt-BR'))){setError('Esse grupo já existe.');return;}
    setGroupDirectory(previous=>[...previous,name]);setNewGroupName('');setNotice('Grupo '+name+' criado.');setError('');
  }
  // All matching profiles remain mounted in one scrollable table. No fixed
  // 10/20/40-profile page limit or second pagination column.
  const pages=1,current=0;
  const pageProfiles=result;
  const pageSelected=pageProfiles.length>0&&pageProfiles.every(p=>selectedIds.has(p.id));
  function toggleSelected(id:string,checked:boolean){setSelectedIds(previous=>{const next=new Set(previous);if(checked)next.add(id);else next.delete(id);return next;});}
  function togglePage(checked:boolean){setSelectedIds(previous=>{const next=new Set(previous);for(const p of pageProfiles){if(checked)next.add(p.id);else next.delete(p.id);}return next;});}
  function selectFiltered(){setSelectedIds(previous=>new Set([...previous,...result.map(p=>p.id)]));}
  async function confirmDelete(){
    if(!deleteTargets||deleting)return;
    const targets=[...deleteTargets];setDeleting(true);setError('');setNotice('');
    let removed=0;const failed:string[]=[];const deleted:string[]=[];
    for(const id of targets){
      const profile=profiles.find(p=>p.id===id);if(!profile)continue;
      try{if(await api.removeConfirmed(id)){removed++;deleted.push(id);}else failed.push(profile.name);}
      catch{failed.push(profile.name);}
    }
    setSelectedIds(previous=>{const next=new Set(previous);deleted.forEach(id=>next.delete(id));return next;});
    setDeleting(false);setDeleteTargets(null);
    if(removed)setNotice(removed+' '+(removed===1?'perfil excluído':'perfis excluídos')+'.');
    if(failed.length)setError(failed.length+' perfil(is) não foram excluídos: '+failed.slice(0,5).join(', ')+(failed.length>5?'…':'')+'. Feche os perfis e tente novamente.');
  }
  async function toggleProxySecrets(id:string){
    if(shownProxies[id]){setShownProxies(prev=>{const next={...prev};delete next[id];return next;});return;}
    if(revealingProxy)return;
    setRevealingProxy(id);
    try{
      const credentials=await api.revealProxyCredentials(id);
      if(credentials)setShownProxies(prev=>({...prev,[id]:credentials}));
      else setNotice('Esse proxy não tem usuário e senha salvos.');
    }catch(err){setError(message(err));}
    finally{setRevealingProxy(null);}
  }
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
  return <>
    <section className="profiles" data-section={section}>{section==='Perfis' ? <h1 className="catalog-accessible-title">Perfis de navegação</h1> : <div className="catalog-overview"><h1>{section}</h1></div>}<header className="catalog-head">
      {section==='Perfis' ? <nav className="group-tabs" aria-label="Filtros de perfis"><button aria-pressed={group===null} onClick={()=>filter(null)}>Todos</button>
    <button type="button" onClick={()=>setSection('Grupos')}>Grupos</button>
    <button aria-pressed={group===''} onClick={()=>filter('')}>Sem grupo</button>
    {group!==null&&group!==''&&<span className="normal-active-group">Grupo: {group}</span>}</nav> : <p className="section-nav-note">{section==='Grupos'?'Organize os perfis por projeto.':section==='Biblioteca de proxies'?'Endereços e rotas dos seus perfis.':section==='Extensões'?'Acesso às extensões de cada perfil.':'Preferências e recuperação da central.'}</p>}
      {section==='Perfis' && <div className="profile-import-actions">
        <button type="button" className="secondary" disabled={!runtime||importing}
          onClick={async()=>{
            setImporting(true);setError('');setNotice('');
            try{
              const result=await window.desktop.importIncognitonCsv();
              if(result){
                 setNotice('Incogniton: '+result.created+' criados, '+result.updated+' existentes atualizados, '+result.skipped+' ignorados, '+result.fingerprintsAssigned+' fingerprints atribuídos e '+result.failed+' falhas.');
                 if(result.failed)setError(result.errors.join(' | '));
               }
            }catch(err){setError(message(err));}
            finally{setImporting(false);}
          }}>{importing?'Importando…':'Importar Incogniton (CSV)'}</button>
        <button className="primary-action" disabled={!runtime} onClick={()=>edit(null)}><span aria-hidden="true" className="action-plus">+</span> Novo perfil</button>
      </div>}
    </header>
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    {section==='Configurações' && <div className="utility-pane settings-container"><SettingsWorkspace overview={children} diagnostics={diagnosticPanel} technical={false}/></div>}
    {section==='Grupos' && <div className="normal-group-workspace">
      <div className="normal-group-create"><label htmlFor="create-normal-group">Criar novo grupo</label><input id="create-normal-group" maxLength={120} placeholder="Ex.: Clientes, Trabalho, Loja 01" value={newGroupName} onChange={e=>setNewGroupName(e.target.value)}/><button type="button" className="primary-action" onClick={createGroup}>+ Criar grupo</button></div>
      <p className="normal-group-help">Abra um grupo para visualizar seus perfis. Você também pode selecionar perfis na lista e usar Mover para grupo. Grupos vazios criados aqui ficam disponíveis neste computador.</p>
      <div className="tile-list">{groupNames.map(g=><div className="normal-group-tile" key={g}><button type="button" onClick={()=>filter(g)}><TabIcon tab="Navegador"/><strong>{g || 'Sem grupo'}</strong><small>{groups.get(g)} perfis · Ver perfis</small></button>
      {g!==''&&<button type="button" className="secondary normal-group-rename" onClick={()=>{const next=window.prompt('Renomear grupo',g);if(next===null)return;const name=next.trim();if(!name||name.length>120){setError('Nome inválido.');return;}if(name!==g&&groups.has(name)){setError('Já existe um grupo com esse nome.');return;}void (async()=>{const ids=profiles.filter(p=>p.group===g).map(p=>p.id);await moveToGroup(ids,name);setGroupDirectory(previous=>[...new Set([...previous.filter(v=>v!==g),name])]);})();}}>Renomear</button>}
      </div>)}</div>
      {!groups.size&&<p>Crie um grupo para começar.</p>}
    </div>}
    {section==='Biblioteca de proxies' && <div className="utility-pane"><h2>Endereços salvos</h2>{!library.length && <p>Guarde um endereço pela aba Proxy de um perfil.</p>}{library.map(p=><p key={p.scheme+p.host+p.port}>{p.scheme.toUpperCase()} · {p.host}:{p.port}</p>)}
    <h2>Configurar por perfil</h2><div className="tile-list">{profiles.map(p=><button key={p.id} onClick={()=>edit(p.id,'Proxy')}><TabIcon tab="Proxy"/><strong>{p.name}</strong><small>{p.proxy?.scheme.toUpperCase()??'Sem proxy'}</small></button>)}</div></div>}
    {section==='Extensões' && <div className="utility-pane"><ExtensionReviewPanel/><h2>Extensões por perfil Chromium 160</h2><p>Selecione um perfil para administrar suas extensões e cookies. Nenhum perfil será aberto por esta lista.</p><label>Buscar perfil<input type="search" placeholder="Nome ou grupo" value={extensionSearch} onChange={e=>setExtensionSearch(e.target.value)}/></label><div className="tile-list">{visibleExtensionProfiles.map(p=><button key={p.id} onClick={()=>edit(p.id,'Extensões e Cookies')}><TabIcon tab="Extensões e Cookies"/><strong>{p.name}</strong><small>{p.group||'Sem grupo'} · {p.open?'Aberto':'Gerenciar'}</small></button>)}</div>{!extensionProfiles.length && <p>Crie um perfil Chromium 160 para gerenciar suas extensões.</p>}{extensionProfiles.length>0&&!visibleExtensionProfiles.length&&<p>Nenhum perfil corresponde à busca.</p>}</div>}
    {section==='Perfis' && <>
    <div className="catalog"><div className="filters"><label className="search-box"><i aria-hidden="true"/><input ref={searchRef} aria-label="Pesquisar perfis" title="Atalho: Ctrl+K" type="search" placeholder="Buscar perfis…" value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}}/></label>
    <div className="normal-view-switch" role="group" aria-label="Visualização dos perfis">
      <button type="button" aria-pressed={normalView==='table'} title="Visualizar em tabela" onClick={()=>setNormalView('table')}>☷ <span>Lista</span></button>
      <button type="button" aria-pressed={normalView==='cards'} title="Visualizar em cartões" onClick={()=>setNormalView('cards')}>▦ <span>Cartões</span></button>
    </div>
    <details className="filter-menu"><summary><ActionIcon name="filter"/> Filtros e visualização <span aria-hidden="true">⌄</span></summary><div className="filter-popover"><label className="filter-control"><ActionIcon name="filter"/><select aria-label="Filtrar por status" value={stateFilter} onChange={e=>{setStateFilter(e.target.value as StatusFilter);setPage(0);}}><option value="">Todos os status</option>{Object.entries({open:'Abertos',closed:'Fechados',starting:'Iniciando',closing:'Encerrando',error:'Com erro'}).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    <label className="filter-control"><ActionIcon name="sort"/><select aria-label="Ordenar perfis" value={preferences.order} onChange={e=>{setPreferences(p=>({...p,order:e.target.value as ProfileOrder}));setPage(0);}}><option value="name">Nome (A–Z)</option><option value="group">Grupo (A–Z)</option><option value="created">Mais recentes</option><option value="updated">Última edição</option></select></label>
    <div className="workspace-view-tools"><button type="button" className="view-favorite" aria-pressed={favoritesOnly} onClick={()=>{setFavoritesOnly(v=>!v);setPage(0);}}><span aria-hidden="true">★</span> Favoritos ({favoriteCount})</button>
    <label>Motor<select aria-label="Filtrar por motor" value={engineFilter} onChange={e=>{setEngineFilter(e.target.value as EngineFilter);setPage(0);}}><option value="">Todos</option><option value="privacy160">Chromium 160</option><option value="electron">Electron</option></select></label>
    <span className="profile-scroll-indicator">Rolagem contínua · {result.length} perfis</span>
    <label className="favorites-first"><input type="checkbox" checked={preferences.favoritesFirst} onChange={e=>{setPreferences(p=>({...p,favoritesFirst:e.target.checked}));setPage(0);}}/> Favoritos primeiro</label>
    <button type="button" className="secondary" onClick={resetFilters}>Limpar filtros</button></div></div></details></div>
    {preferencesError&&<p role="status">Preferências não puderam ser salvas neste ambiente. As mudanças valem apenas nesta sessão.</p>}
    <details className="normal-bulk-details" open={selectedProfiles.length>0}><summary>Ações em lote <strong>{selectedProfiles.length} selecionado(s)</strong></summary><div className="profile-bulk-toolbar">
      <label className="profile-bulk-check"><input type="checkbox" checked={pageSelected} onChange={e=>togglePage(e.target.checked)}/> Selecionar página</label>
      <button type="button" className="secondary" disabled={!result.length} onClick={selectFiltered}>Selecionar todos os filtrados ({result.length})</button>
      <span className="profile-bulk-count">{selectedProfiles.length} selecionado(s)</span>
      <button type="button" className="secondary" disabled={batchWorking||!selectedProfiles.some(p=>!p.open&&p.state==='closed'&&p.engine==='privacy160'&&!!runtime?.privacy160)} onClick={()=>void batchSession('open')}>{batchWorking?'Processando…':'Abrir selecionados'}</button>
      <button type="button" className="secondary" disabled={batchWorking||!selectedProfiles.some(p=>p.open&&p.state==='open')} onClick={()=>void batchSession('close')}>{batchWorking?'Processando…':'Fechar selecionados'}</button>
      <button type="button" className="secondary" disabled={!selectedProfiles.length||groupMoving} onClick={()=>openMoveDialog(selectedProfiles.map(p=>p.id))}>Mover para grupo</button>
      <button type="button" className="secondary" disabled={assigningMissing||!selectedProfiles.some(p=>p.engine==='privacy160'&&!p.open&&!p.catalogReference)}
        title="Somente perfis fechados sem fingerprint atribuído; outros são preservados."
        onClick={async()=>{
          setAssigningMissing(true);setError('');setNotice('');
          try{
            const targets=selectedProfiles.filter(p=>p.engine==='privacy160'&&!p.catalogReference);
            const result=await api.assignMissingCatalog(targets.map(p=>p.id));
            setNotice(result.assigned+' perfil(is) receberam fingerprints distintos do catálogo.');
            if(result.failed.length)setError('Não foi possível atualizar: '+result.failed.slice(0,5).join(', '));
          }catch(err){setError(message(err));}finally{setAssigningMissing(false);}
        }}>{assigningMissing?'Atribuindo…':'Atribuir fingerprints pendentes'}</button>
      <button type="button" className="secondary" disabled={!selectedProfiles.length} onClick={()=>setSelectedIds(new Set())}>Limpar seleção</button>
      <button type="button" className="profile-bulk-danger" disabled={!selectedProfiles.length||deleting} onClick={()=>setDeleteTargets(selectedProfiles.map(p=>p.id))}>Excluir selecionados</button>
    </div></details>
    <div className="registry profile-scroll-registry" data-view={normalView} aria-label="Lista de perfis com rolagem vertical"><table><thead><tr><th scope="col">Selecionar</th>{['Nome','Proxy','Grupo','Tags','Status','Navegador','Última edição','Ações'].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
    <tbody>{pageProfiles.map(p=>{
      const disabled=busy.has(p.id) || p.state==='starting' || p.state==='closing';
      const unavailable=p.engine!=='privacy160' || !runtime?.privacy160;
      return <tr key={p.id} aria-label={p.name} className={[selectedIds.has(p.id)?'profile-row-selected':'',p.open?'profile-row-open':''].filter(Boolean).join(' ')}>
         <td><input type="checkbox" aria-label={'Selecionar '+p.name} checked={selectedIds.has(p.id)} onChange={e=>toggleSelected(p.id,e.target.checked)}/></td>
        <th scope="row"><div className="profile-name"><button type="button" className="favorite-star" aria-label={favoriteIds.has(p.id)?`Retirar ${p.name} dos favoritos`:`Adicionar ${p.name} aos favoritos`} aria-pressed={favoriteIds.has(p.id)} title={favoriteIds.has(p.id)?'Retirar dos favoritos':'Adicionar aos favoritos'} onClick={()=>setPreferences(pref=>toggleFavorite(pref,p.id))}>{favoriteIds.has(p.id)?'★':'☆'}</button><i aria-hidden="true">{p.name.charAt(0).toUpperCase()}</i><div><strong>{p.name}</strong>
        <button className="identity-link" disabled={disabled} aria-label="Identidade" onClick={()=>edit(p.id,p.engine==='privacy160'?'Hardware e Fingerprint':'Navegador')}>{p.observation?'Identidade medida':p.catalogReference?'Fingerprint atribuído':'Identidade pendente'}</button>{p.catalogReference&&<small className="profile-catalog-reference" title={'Registro do catálogo: '+p.catalogReference}>ID {p.catalogReference}</small>}</div></div>{p.problem && <small className="danger">{p.problem}</small>}</th>
        <td><div className="profile-proxy-display">
          <div className="profile-proxy-status-line">
            {p.proxy&&<button type="button" className={'profile-proxy-health '+(p.proxy.health??'untested')}
              disabled={busy.has(p.id)||p.state==='starting'||p.state==='closing'}
              title={p.proxy.health==='ok'?'Proxy respondeu ao último teste':p.proxy.health==='failed'?'Falha confirmada; clique para testar novamente':'Proxy ainda não testado; clique para testar'}
              aria-label={'Testar proxy de '+p.name}
              onClick={()=>void act(p.id,async()=>{const result=await api.testProxy(p.id);setNotice('Proxy de '+p.name+' funcional · IP '+result.ip+' · '+result.latencyMs+' ms.');})}>
              <span aria-hidden="true">{p.proxy.health==='ok'?'●':p.proxy.health==='failed'?'✕':'●'}</span>
              <span>{p.proxy.health==='ok'?'Online':p.proxy.health==='failed'?'Offline':'Testar'}</span>
            </button>}
          </div>
          <button className="cell profile-proxy-cell" disabled={disabled} aria-label={'Proxy de '+p.name} onClick={()=>edit(p.id,'Proxy')} title={p.proxy?.error??(p.proxy?`${p.proxy.scheme.toUpperCase()} · ${p.proxy.host}:${p.proxy.port}`:'Sem proxy')}>{!p.proxy?'Sem proxy':<><span className="profile-proxy-type">{p.proxy.scheme.toUpperCase()}</span><span className="profile-proxy-endpoint">{p.proxy.host}:{p.proxy.port}</span>{p.proxy.error&&<span className="profile-proxy-error">Com erro</span>}</>}</button>
          {p.proxy?.authenticated&&<button type="button" className="profile-proxy-reveal" disabled={revealingProxy!==null} onClick={()=>void toggleProxySecrets(p.id)} aria-label={(shownProxies[p.id]?'Ocultar':'Mostrar')+' usuário e senha do proxy de '+p.name}>{shownProxies[p.id]?'Ocultar login':revealingProxy===p.id?'Lendo…':'Mostrar login'}</button>}
          {shownProxies[p.id]&&<div className="profile-proxy-secret" aria-label="Credenciais visíveis do proxy"><span>Usuário: {shownProxies[p.id].username}</span><span>Senha: {shownProxies[p.id].password}</span></div>}
        </div></td>
        <td><button type="button" className="normal-group-cell" disabled={disabled} title="Mover este perfil para outro grupo" onClick={()=>openMoveDialog([p.id])}>{p.group||'Sem grupo'} <span aria-hidden="true">↗</span></button></td><td className="tags">{p.tags?p.tags.split(', ').map(t=><span key={t}>{t}</span>):'—'}</td>
        <td><span className={'badge '+p.state}>{{open:'Aberto',closed:'Pronto',starting:'Iniciando',closing:'Encerrando',error:'Erro'}[p.state]}{p.open && p.launchMode?(p.launchMode==='normal'?'':' · Diagnóstico'):''}</span></td>
        <td><span className="profile-browser-version" title={p.engine==='privacy160'?'Chromium '+(p.engineVersion??runtime?.privacy160??'160'):'Electron · arquivado'}>{p.engine==='privacy160'?'160':'Electron'}</span></td>
        <td><time dateTime={new Date(p.updated).toISOString()} title={new Date(p.updated).toLocaleString('pt-BR')}>{new Date(p.updated).toLocaleDateString('pt-BR',{day:'2-digit',month:'short'})}</time></td>
        <td><div className="row-actions"><button className={p.open?'profile-close-action':'profile-open-action'} disabled={disabled || (!p.open && unavailable)} onClick={()=>act(p.id,()=>p.open ? api.close(p.id) : api.openNormal(p.id))}>{p.open ? 'Fechar' : 'Abrir'}</button>
        <details className="normal-row-menu"><summary aria-label={'Ações de '+p.name} title="Mais ações">⋮</summary><div className="normal-row-popover">
          <button type="button" disabled={disabled} onClick={()=>edit(p.id)}>Editar perfil</button>
          <button type="button" disabled={disabled} onClick={()=>openMoveDialog([p.id])}>Mover para grupo</button>
          <button type="button" disabled={disabled || p.engine!=='privacy160'} onClick={()=>act(p.id,async()=>{await api.duplicate(p.id);setNotice('Perfil duplicado.');})}>Duplicar</button>
          <button type="button" className="danger" disabled={disabled||p.open} onClick={()=>setDeleteTargets([p.id])}>Excluir</button>
        </div></details></div></td></tr>;
    })}</tbody></table>{!result.length && <div className="empty"><div className="empty-art" aria-hidden="true"><div/><i>+</i></div><h2>{!loaded?(error?'Catálogo indisponível':'Carregando perfis…'):profiles.length?'Nenhum perfil encontrado':'Nenhum perfil de navegador ainda'}</h2>
    <p>{profiles.length?'Revise a busca e os filtros selecionados.':'Crie seu primeiro perfil para navegar com sessões independentes, proxy e preferências personalizadas.'}</p>
    {loaded && !!profiles.length && <button type="button" className="secondary" onClick={resetFilters}>Limpar filtros</button>}{loaded && !profiles.length && <><button className="primary-action" disabled={!runtime} onClick={()=>edit(null)}>+ Criar primeiro perfil</button><div className="empty-features"><span><TabIcon tab="Geral"/>Perfis separados</span><span><TabIcon tab="Proxy"/>Suporte a proxies</span><span><TabIcon tab="Privacidade e Rede"/>Controles de privacidade</span></div></>}</div>}</div></div>
    {loaded && profiles.length>0 && <p className="catalog-count">{result.length} de {profiles.length} {profiles.length===1?'perfil':'perfis'} · {countOpen} em execução · role para ver os demais perfis</p>}
    {pages>1 && <nav aria-label="Páginas"><button disabled={!current} onClick={()=>setPage(current-1)}>Anterior</button>{current+1} de {pages}<button disabled={current+1===pages} onClick={()=>setPage(current+1)}>Próxima</button></nav>}</>}
    {groupTargetIds&&<div className="studio-delete-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!groupMoving)setGroupTargetIds(null);}}><section className="normal-group-dialog" role="dialog" aria-modal="true" aria-label="Mover perfis para grupo"><h2>Mover para grupo</h2><p>{groupTargetIds.length} perfil(is) selecionado(s). Não altera cookies, proxy ou fingerprint.</p><label>Grupo de destino<select value={groupDestination} onChange={e=>setGroupDestination(e.target.value)}><option value="">Sem grupo</option>{groupNames.filter(Boolean).map(g=><option key={g} value={g}>{g}</option>)}</select></label><label>Ou criar grupo pelo nome<input maxLength={120} value={groupDestination} onChange={e=>setGroupDestination(e.target.value)} placeholder="Nome do grupo (opcional)"/></label><div className="normal-group-dialog-actions"><button type="button" className="secondary" disabled={groupMoving} onClick={()=>setGroupTargetIds(null)}>Cancelar</button><button type="button" disabled={groupMoving} onClick={()=>void moveToGroup(groupTargetIds,groupDestination)}>{groupMoving?'Movendo…':'Mover perfis'}</button></div></section></div>}
    {deleteTargets && <div className="studio-delete-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!deleting)setDeleteTargets(null);}}><section className="studio-delete-dialog" role="alertdialog" aria-modal="true" aria-labelledby="studio-delete-title" aria-describedby="studio-delete-detail">
      <div className="studio-delete-symbol" aria-hidden="true">!</div>
      <h2 id="studio-delete-title">{deleteTargets.length===1?'Excluir este perfil?':'Excluir '+deleteTargets.length+' perfis?'}</h2>
      <p id="studio-delete-detail">Esta ação remove os dados locais de navegação e as configurações dos perfis selecionados. Não será possível desfazê-la.</p>
      <div className="studio-delete-summary">{deleteTargets.map(id=>profiles.find(p=>p.id===id)?.name).filter(Boolean).slice(0,8).map((name,i)=><span key={i}>{name}</span>)}{deleteTargets.length>8&&<span>e mais {deleteTargets.length-8} perfis</span>}</div>
      <div className="studio-delete-actions"><button type="button" autoFocus disabled={deleting} onClick={()=>setDeleteTargets(null)}>Cancelar</button><button type="button" className="studio-delete-confirm" disabled={deleting} onClick={()=>void confirmDelete()}>{deleting?'Excluindo…':deleteTargets.length===1?'Excluir perfil':'Excluir '+deleteTargets.length+' perfis'}</button></div>
    </section></div>}
    {editor && (editor.id===null || profiles.some(p=>p.id===editor.id)) && <Editor groups={groupNames} openCreated={id=>void act(id,()=>api.openNormal(id))} profile={profiles.find(p=>p.id===editor.id) ?? null} runtime={runtime} initial={editor.tab}
      done={saved=>{setEditor(undefined);if(saved)setNotice('Configuração salva.');}}/>}
    </section></>;
}
