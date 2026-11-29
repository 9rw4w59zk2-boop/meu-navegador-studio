import {ProxyPaste} from './proxy-paste';
import type {ProfileLaunchOptions} from './background-policy';
import type {BrowserContext} from 'playwright-core';
import type {CreationOptions,ExtensionChange,Settings} from '../shared/profiles';
import type {ProxyAuth} from '../shared/proxy';
import {httpsAddress} from '../shared/address';
import { BrowserWindow, dialog, type Session } from 'electron';
import { browsingSession, updateGuestTitle } from './navigation';
import type { CookieScope, Profile } from '../shared/profiles';
import { profileId, ProfileStore } from './profile-store';
import { rm } from 'node:fs/promises';
import { ExternalEngine } from './external-engine';
import { log } from './log';
import { ProxyManager, endpointOf } from './proxy-manager';
import { promptCredentials, seal, unseal } from './proxy-credentials';
import { IdentityManager } from './identity-manager';
import {applyCatalogWindow,applyPoolHardware,type CatalogChoice} from '../shared/fingerprint-pool';
import {applyNormalCatalogGraphics} from '../shared/normal-catalog-graphics';
import { assertRouteCompatible, validateIdentity } from '../shared/identity';

export class ProfileManager {
  private readonly external: ExternalEngine;
  private readonly inspectors = new Map<string, { window: BrowserWindow; ready: Promise<void> }>();
  private readonly windows = new Map<string, { window: BrowserWindow; profile: Profile; state: 'starting'|'open'; ready: Promise<void> }>();
  private readonly sessions = new Map<string, Session>();
  private readonly confirming = new Set<string>();
  private readonly proxies: ProxyManager;
  private readonly identity: IdentityManager;
  private readonly changingRoute = new Set<string>();
  private readonly maintainingProfile = new Set<string>();
  constructor(readonly store: ProfileStore, private readonly changed: () => void) {
    this.proxies = new ProxyManager(store, changed);
    this.external = new ExternalEngine(store, changed,(id,error)=>this.proxies.status(id,error));
    this.identity = new IdentityManager(store);
  }

  runningCount(){return this.windows.size+this.external.runningCount();}
  launchPolicyAudit(id:string){return this.external.launchPolicyAudit(id);}


  list() {
    const views = this.proxies.views();
    return this.store.list().map(p => ({ ...p, ...(p.engine === 'privacy160' ? this.external.view(p.id) :
      { open: this.windows.has(p.id), state: this.windows.get(p.id)?.state ?? 'closed' }), proxy: views.get(p.id) ?? null }));
  }

  /** Credentials are returned only after an explicit click in the local UI.
   * Never include them in profile:list, logs, diagnostic export or persisted UI state. */
  async revealProxyCredentials(input:unknown){
    const profile=this.available(input);
    const saved=this.store.readProxy(profile.id);
    if(!saved?.endpoint || !saved.secret)return null;
    return unseal(saved.secret);
  }

  setRotationOrigin(input:unknown,value:unknown) {
    const {id}=this.closedExternalProfile(input);
    if (!this.store.readProxy(id)) throw Error('Configure o proxy do perfil.');
    const url=httpsAddress(value);
    if (value!==null && (!url || url.search || url.hash || url.href.length>512 || !/^\/[a-z0-9/_-]*$/i.test(url.pathname)))
      throw Error('Informe um endpoint HTTPS público do provedor sem tokens, consulta ou credenciais.');
    this.store.setRotationOrigin(id,url?(url.pathname==='/'?url.origin:url.href):null);
  }

  async rotationAuthorization(input:unknown,action:unknown,parent:BrowserWindow){
    const {id}=this.closedExternalProfile(input),origin=this.store.rotationOrigin(id);
    if(action==='status')return !!this.store.rotationToken(id);
    if(!origin)throw Error('Salve o endpoint do provedor primeiro.');
    if(action!=='clear'&&action!=='enter')throw Error('Operação inválida.');
    this.changingRoute.add(id);
    try{
      if(action==='clear')this.store.saveRotationToken(id,origin,null);
      else{
        const secret=await promptCredentials(parent,new URL(origin).host,'renewal');
        if(secret)this.store.saveRotationToken(id,origin,await seal(secret));
      }
      return !!this.store.rotationToken(id);
    }finally{this.changingRoute.delete(id);}
  }
  async renewProxy(input:unknown) {
    const {id}=this.closedExternalProfile(input);
    const origin=this.store.rotationOrigin(id);
    if (!origin || !this.store.readProxy(id)) throw Error('Configure o serviço de renovação desta rota.');
    const wait=this.store.rotationWait(id);
    if(wait)throw Error('Renovação em espera pelo provedor. Tente após '+wait+' segundos.');
    this.changingRoute.add(id);
    try {
      const before=await this.external.testProxy(id);
      const status=await this.external.requestRotation(id,origin);
      if(status===202)return {before:before.ip,after:null};
      try {
        const after=await this.external.testProxy(id);
        return {before:before.ip,after:after.ip};
      } catch { throw Error('O provedor aceitou o pedido. A consulta posterior de IP falhou.'); }
    } finally { this.changingRoute.delete(id); }
  }

  setIpObserver(input:unknown,value:unknown){
    const profile=this.available(input);
    if(profile.engine!=='privacy160' || this.external.active(profile.id))throw Error('Feche o perfil Chromium 160 para alterar o observador.');
    const url=httpsAddress(value);
    if(value!==null && (!url || url.search || url.hash || url.href.length>2048))
      throw Error('Use um endereço HTTPS sem credenciais, consulta ou fragmento.');
    this.store.setIpObserver(profile.id,url?.href??null);
  }
  setStartupRoute(input:unknown,mode:unknown) {
    const profile=this.available(input);
    if(profile.engine!=='privacy160' || this.external.active(profile.id))throw Error('Feche o perfil Chromium 160 antes de alterar a rota.');
    this.store.setStartupRoute(profile.id,mode);
  }
  async reconnectStandby(input:unknown,parent:BrowserWindow){
    const profile=this.available(input),id=profile.id,view=this.external.view(id);
    if(view.launchMode!=='normal'||view.state!=='open'||!this.store.standby(id))throw Error('Abra o perfil normal e configure uma reserva antes de reconectar.');
    this.changingRoute.add(id);
    try{
      const answer=await dialog.showMessageBox(parent,{type:'question',buttons:['Cancelar','Fechar e reconectar'],defaultId:0,cancelId:0,
        message:'Fechar as janelas deste perfil e reabrir pelo proxy de reserva?',detail:'Salve formulários e documentos abertos. A reserva será testada antes do fechamento.'});
      if(answer.response!==1)return false;
      await this.external.testProxy(id,'standby');
      await this.external.close(id);
      await this.external.ensureIdle(id);
      this.store.updateStandby(id,'switch');
      this.external.clearError(id);
      await this.external.open(profile,'normal',true);
      return true;
    }finally{this.changingRoute.delete(id);}
  }
  updateStandby(input:unknown,action:unknown) {
    const profile=this.available(input);
    if(profile.engine!=='privacy160' || (action!=='remember' && action!=='switch' && action!=='forget'))throw Error('Operação de reserva inválida.');
    if(this.external.active(profile.id))throw Error('Feche o perfil antes de alterar a rota.');
    const standby=this.store.updateStandby(profile.id,action);
    if(action==='switch'){
      this.external.clearError(profile.id);
      this.proxies.status(profile.id);
    }
    return standby;
  }

  readonly paste = new ProxyPaste();
  private authSource(auth:ProxyAuth,value:unknown,parent:BrowserWindow) {
    if(typeof auth==='object' && auth!==null){
      const entered=this.paste.credentials(auth.ticket,endpointOf(value));
      return {choice:'prompt' as const,prompt:async()=>entered};
    }
    return {choice:auth,prompt:(address:string)=>promptCredentials(parent,address)};
  }

  async createConfigured(settings:Settings,options:CreationOptions,parent:BrowserWindow){
    if(options?.catalog && settings.engine!=='privacy160')throw Error('O catálogo exige um motor Chromium compatível.');
    const [receipt]=options?.catalog?await (await import('./catalog-session')).reserveReferences('primary',options.catalog,1,this.store.workspace):[];
    if(!options?.proxy || !options.identity)throw Error('Configuração de criação incompleta.');
    if(receipt&&settings.requiredChromium&&settings.requiredChromium!==receipt.version)
      throw Error('A versão fixada no perfil diverge do motor medido.');
    const {proxy,media,sharedLock}=options;
    const {choice,prompt}=this.authSource(proxy.auth,proxy.endpoint,parent);
    const route=await this.proxies.prepareRoute(null,settings.engine==='privacy160',proxy.endpoint,choice,prompt);
    if(!route)throw Error('Entrada de credenciais cancelada.');
    let standby=null;
    if(proxy.standby){
      if(settings.engine!=='privacy160' || !route.endpoint || !proxy.standby.endpoint)throw Error('A reserva exige um proxy ativo do Chromium 160.');
      const reserve=this.authSource(proxy.standby.auth,proxy.standby.endpoint,parent);
      standby=await this.proxies.prepareRoute(null,true,proxy.standby.endpoint,reserve.choice,reserve.prompt);
      if(!standby)throw Error('Entrada de credenciais cancelada.');
    }
    const backup=standby;
    const id=this.store.create(settings,id=>{
      if(receipt)this.store.recordCatalog(id,receipt);
      if(options.extensionIds?.length){if(settings.engine!=='privacy160')throw Error('Seleção de extensões exige Chromium 160.');this.store.assignExtensions(id,options.extensionIds);}
      if(backup?.endpoint)this.store.writeStandby(id,backup.endpoint,backup.secret);
      if(route.endpoint)this.store.writeProxy(id,route.endpoint,route.secret);
      if(proxy.startupRoute)this.setStartupRoute(id,proxy.startupRoute);
      let identity=validateIdentity(options.identity);
      if(receipt){
        identity=receipt.hardware
          ?applyPoolHardware(identity,receipt.hardware,receipt.native)
          :applyCatalogWindow(identity,receipt.windowSize);
        // A catalog window size does not define screen dimensions. Keep any
        // explicit presentation or launch preference already set by the user.
        if(receipt.hardware && identity.mode==='manual' && !identity.display && !identity.launchFlags?.length)
          identity=applyCatalogWindow(identity,receipt.windowSize);
        if(receipt.trial){
          identity=applyNormalCatalogGraphics(identity,receipt.graphics);
        }
      }
      const pin=settings.requiredChromium;
      if(pin){
        if(identity.mode==='manual' && identity.pinnedVersion && identity.pinnedVersion!==pin)
          throw Error('As versões escolhidas no perfil e na identidade divergem.');
        if (identity.mode === 'manual') identity = {...identity, pinnedVersion: pin};
        else {
          const { graphicsPreset, localWebgl } = validateIdentity(identity);
          identity = { ...this.store.identity(id).requested, ...(graphicsPreset ? { graphicsPreset } : {}), ...(localWebgl ? { localWebgl } : {}) };
        }
      }
      this.setIdentity(id,identity);
      if(media)this.setMedia(id,media);
      if(sharedLock)this.setSharedLock(id,sharedLock);
      if(proxy.observer)this.setIpObserver(id,proxy.observer);
      if(proxy.rotation)this.setRotationOrigin(id,proxy.rotation);
    });
    if(typeof proxy.auth==='object')this.paste.discard(proxy.auth.ticket);
    if(typeof proxy.standby?.auth==='object')this.paste.discard(proxy.standby.auth.ticket);
    return id;
  }

  /** Replace a closed profile's catalog entry without resetting cookies,
   * userData, proxy, groups, storage or sessions. Returns the saved ID. */
  async replaceCatalog(input:unknown,choice:CatalogChoice):Promise<string>{
    const profile=this.available(input);
    if(profile.engine!=='privacy160')throw Error('Perfil precisa utilizar Chromium 160.');
    if(this.external.active(profile.id)||this.windows.has(profile.id)||this.inspectors.has(profile.id))
      throw Error('Feche o perfil e o Inspector antes de alterar seu fingerprint.');
    if(!choice||!['auto','manual'].includes(choice.mode))
      throw Error('Selecione um fingerprint válido.');
    const catalog=await import('./catalog-session');
    let selected=choice;
    if(choice.mode==='auto'){
      const pool=await catalog.checkCatalog('primary',this.store.workspace);
      const used=new Set(this.store.list().map(p=>p.catalogReference).filter(Boolean));
      const compatible=pool.eligible.filter(row=>!used.has(row.id)&&
        (!pool.supportsIndividualHardware||!!(row.manual.limits&&row.hardware)));
      if(!compatible.length)throw Error('Não há fingerprint automática compatível e ainda não usada neste catálogo.');
      const item=compatible[Math.floor(Math.random()*compatible.length)];
      selected={mode:'manual',id:item.id};
    }
    const [receipt]=await catalog.reserveReferences('primary',selected,1,this.store.workspace);
    if(!receipt)throw Error('Fingerprint indisponível no catálogo ativo.');
    const original=this.store.identity(profile.id).requested;
    const manual=original.mode==='manual'?original:undefined;
    // Old catalog CPU/RAM, window size and graphics labels must not conflict
    // with the new selected reference. Preserve unrelated privacy choices.
    const baseline=validateIdentity({...original,mode:'manual',version:1,
      languages:manual?.languages??[],referenceTimeZone:manual?.referenceTimeZone??null,
      webRTC:manual?.webRTC??'inherit',
      hardware:undefined,display:undefined,graphics:undefined,
      graphicsPreset:undefined,localWebgl:undefined,
      maskWebgl:undefined,webglLabels:undefined,nativeWebglInfo:undefined
    });
    let identity=receipt.hardware?applyPoolHardware(baseline,receipt.hardware,receipt.native)
      :applyCatalogWindow(baseline,receipt.windowSize);
    if(receipt.hardware && identity.mode==='manual' && !identity.display && !identity.launchFlags?.length)
      identity=applyCatalogWindow(identity,receipt.windowSize);
    if(receipt.trial)identity=applyNormalCatalogGraphics(identity,receipt.graphics);
    this.store.replaceImportedCatalog(profile.id,receipt,identity);
    this.changed();
    return receipt.id;
  }

  /** Existing CSV importer delegates to the same safe replacement path. */
  async assignImportedCatalog(input:unknown,fingerprintId:string){
    await this.replaceCatalog(input,{mode:'manual',id:fingerprintId});
  }
  /** Assign unique IDs to existing, closed profiles that still have no
   * catalog receipt. Never replace an already assigned fingerprint. */
  async assignMissingCatalog(input:unknown):Promise<{assigned:number;failed:string[]}>{
    if(!Array.isArray(input)||input.length<1||input.length>100||!input.every(id=>typeof id==='string')||
      new Set(input).size!==input.length)throw Error('Selecione de 1 a 100 perfis distintos.');
    const candidates=input.map(id=>this.available(id)).filter(profile=>
      profile.engine==='privacy160' && !this.store.list().some(p=>p.id===profile.id&&!!p.catalogReference));
    if(!candidates.length)return {assigned:0,failed:[]};
    if(candidates.some(profile=>this.external.active(profile.id)||this.windows.has(profile.id)||this.inspectors.has(profile.id)))
      throw Error('Feche os perfis selecionados e o Inspector antes de atribuir fingerprints.');
    const pool=await (await import('./catalog-session')).checkCatalog('primary',this.store.workspace);
    const inUse=new Set(this.store.list().map(profile=>profile.catalogReference).filter(Boolean));
    const choices=pool.eligible.filter(entry=>!inUse.has(entry.id)&&
      (!pool.supportsIndividualHardware||!!(entry.manual.limits&&entry.hardware)));
    if(choices.length<candidates.length)throw Error('O catálogo não possui IDs compatíveis suficientes para os perfis selecionados.');
    let assigned=0;const failed:string[]=[];
    for(let i=0;i<candidates.length;i++){
      try{await this.replaceCatalog(candidates[i].id,{mode:'manual',id:choices[i].id});assigned++;}
      catch{failed.push(candidates[i].name);}
    }
    return {assigned,failed};
  }

  async setProxy(input: unknown, endpoint: unknown, auth: ProxyAuth, parent: BrowserWindow) {
    const { id } = this.available(input);
    if (this.external.active(id) || this.windows.has(id)) throw new Error('Feche o perfil para alterar o proxy.');
    if (this.inspectors.has(id)) throw new Error('Feche o Inspector deste perfil para alterar o proxy.');
    assertRouteCompatible(this.store.identity(id).requested, endpoint !== null);
    this.changingRoute.add(id);
    try {
      const {choice,prompt}=this.authSource(auth,endpoint,parent);
      const saved=await this.proxies.save(id,endpoint,choice,prompt);
      if(saved && typeof auth==='object')this.paste.discard(auth.ticket);
      if (saved) this.external.clearError(id);
      return saved;
    }
    finally { this.changingRoute.delete(id); }
  }

  async testDraftProxy(parent:BrowserWindow,input:unknown,engine:unknown,draft:import('../shared/proxy').ProxyDraft){
    const profile=input===null?null:this.available(input);
    if(!draft?.endpoint || !['electron','privacy160'].includes(String(engine)) || (profile && profile.engine!==engine))
      throw Error('Configure uma rota válida antes de testar.');
    const observer=draft.observer && httpsAddress(draft.observer);
    if(draft.observer && (!observer || observer.search || observer.hash))throw Error('Observador de IP inválido.');
    const {choice,prompt}=this.authSource(draft.auth,draft.endpoint,parent);
    const route=await this.proxies.prepareRoute(profile?.id??null,engine==='privacy160',draft.endpoint,choice,prompt);
    if(!route?.endpoint)throw Error('Teste cancelado.');
    return this.external.testDraftRoute({endpoint:route.endpoint,secret:route.secret?Buffer.from(route.secret):null},observer ? observer.href : null);
  }

  async testProxy(input: unknown, route:unknown='active') {
    if(route!=='active' && route!=='standby')throw Error('Rota de teste inválida.');
    const { id } = this.available(input);
    this.changingRoute.add(id);
    try {
      if(route==='standby'){
        if(this.store.get(id).engine!=='privacy160' || !this.store.standby(id))throw Error('Reserva indisponível.');
        return await this.external.testProxy(id,'standby');
      }
      if (this.store.get(id).engine === 'privacy160') {
        try {
          const result = await this.external.testProxy(id);
          this.proxies.status(id);
          this.proxies.markTest(id,true);
          return result;
        } catch (error) {
          this.proxies.status(id, error instanceof Error ? error.message : 'Falha de proxy.');
          throw error;
        }
      }
      await this.windows.get(id)?.ready;
      return await this.proxies.test(id);
    } finally { this.changingRoute.delete(id); }
  }

  private available(id: unknown) {
    const profile = this.store.get(id);
    if(this.maintainingProfile.has(profile.id)) throw Error('Aguarde a manutenção do armazenamento deste perfil.');
    if (this.changingRoute.has(profile.id)) throw new Error('Aguarde a operação de proxy deste perfil.');
    if (this.confirming.has(profile.id)) throw new Error('Exclusão em andamento.');
    return profile;
  }

  setIdentity(input: unknown, settings: unknown) {
    const { id } = this.available(input);
    if (this.external.active(id) || this.windows.has(id) || this.inspectors.has(id))
      throw new Error('Feche a navegação e o Inspector deste perfil para salvar a identidade.');
    this.identity.save(id, settings, this.sessions.get(id));
  }

  private closedExternalProfile(input:unknown) {
    const profile=this.available(input);
    if(profile.engine!=='privacy160') throw Error('Esta opção exige o Chromium 160.');
    if(this.external.active(profile.id)) throw Error('Feche a janela do perfil antes de alterar os dados locais.');
    return profile;
  }
  setSharedLock(input:unknown,enabled:unknown) {
    const profile=this.closedExternalProfile(input);
    if(typeof enabled!=='boolean')throw Error('Configuração de bloqueio inválida.');
    this.store.setSharedLock(profile.id,enabled);
  }
  setMedia(input:unknown,policy:unknown) {
    this.store.saveMedia(this.closedExternalProfile(input).id,policy);
  }
  async extensions(input:unknown,change:unknown) {
    const {id}=this.closedExternalProfile(input);
    let command:ExtensionChange|undefined;
    if(change!==undefined){
      const v=change as Record<string,unknown>|null;
      if(!v || typeof v.id!=='string' || !/^[a-p]{32}$/.test(v.id) || Object.keys(v).length!==2)
        throw Error('Alteração de extensão inválida.');
      if(typeof v.enabled==='boolean')command={id:v.id,enabled:v.enabled};
      else if(v.reload===true)command={id:v.id,reload:true};
      else throw Error('Alteração de extensão inválida.');
    }
    this.maintainingProfile.add(id);
    try{return await this.external.extensions(id,command);}finally{this.maintainingProfile.delete(id);}
  }
  private cookieProfile(input:unknown,scope:unknown):Profile & {cookieScope:CookieScope} {
    if (scope===undefined || scope==='persistent') return {...this.closedExternalProfile(input),cookieScope:'persistent'};
    if (scope!=='session' && scope!=='livePersistent') throw Error('Escopo de cookies inválido.');
    const profile=this.available(input);
    if (profile.engine!=='privacy160' || this.external.view(profile.id).state!=='open')
      throw Error('Abra o perfil Chromium 160 para acessar os cookies da sessão em uso.');
    return {...profile,cookieScope:scope};
  }
  async editableCookies(input:unknown,scope:unknown) {
    const {id,cookieScope}=this.cookieProfile(input,scope);
    this.maintainingProfile.add(id);
    try{return await this.external.editableCookies(id,cookieScope);}finally{this.maintainingProfile.delete(id);}
  }
  async changeCookie(input:unknown,token:unknown,value:unknown,scope:unknown) {
    const {id,cookieScope}=this.cookieProfile(input,scope);
    if(typeof token!=='string' || !/^[0-9a-f]{64}$/.test(token) || typeof value!=='string' ||
        value.length>4096 || /[^\x21\x23-\x2b\x2d-\x3a\x3c-\x5b\x5d-\x7e]/.test(value))
      throw Error('Informe um valor de cookie ASCII válido.');
    this.maintainingProfile.add(id);
    try{await this.external.changeCookie(id,token,value,cookieScope);}finally{this.maintainingProfile.delete(id);}
  }
  async removeCookie(input:unknown,token:unknown,scope:unknown,parent:BrowserWindow) {
    const profile=this.cookieProfile(input,scope);
    if(typeof token!=='string' || !/^[0-9a-f]{64}$/.test(token))throw Error('Seleção de cookie inválida.');
    this.maintainingProfile.add(profile.id);
    try{
      const {cookieScope}=profile;
      const item=(await this.external.editableCookies(profile.id,cookieScope)).find(cookie=>cookie.token===token);
      if(!item)throw Error('Cookie alterado, expirado ou de outro perfil. Atualize a lista.');
      const choice=await dialog.showMessageBox(parent,{type:'warning',title:'Excluir cookie',
        message:'Excluir '+item.name+' do perfil '+profile.name+'?',
        detail:item.domain+item.path+(item.partition?' · '+item.partition:''),
        buttons:['Cancelar','Excluir cookie'],defaultId:0,cancelId:0,noLink:true});
      if(choice.response!==1)return false;
      await this.external.removeCookie(profile.id,token,cookieScope);return true;
    }finally{this.maintainingProfile.delete(profile.id);}
  }
  async cookieArchive(input:unknown,action:unknown,parent:BrowserWindow,scope:unknown,format:unknown='protected') {
    const {id,name,cookieScope}=this.cookieProfile(input,scope);
    if(action!=='export' && action!=='import')throw Error('Operação de cookies inválida.');
    this.maintainingProfile.add(id);
    try {
      if(format!=='protected' && format!=='json' && format!=='netscape' && format!=='base64-json' && format!=='base64-netscape')throw Error('Formato de cookies desconhecido.');
      if(format!=='protected'){
        if(cookieScope==='session')throw Error('Para cookies temporários, utilize o backup protegido.');
        const exporting=action==='export';
        if(!exporting && cookieScope!=='persistent')throw Error('Feche o perfil antes de importar cookies deste arquivo.');
        const choice=await dialog.showMessageBox(parent,{type:'warning',title:'Transferência de cookies · '+name,
          message:exporting?'Criar um arquivo legível fora deste perfil?':'Importar um arquivo de cookies neste perfil?',
          detail:exporting?'JSON, Netscape e Base64 podem conter dados de acesso legíveis. Guarde o arquivo em local privado.':'Use um arquivo de sua confiança. Os cookies existentes têm prioridade.',
          buttons:['Cancelar',exporting?'Exportar':'Importar'],defaultId:0,cancelId:0,noLink:true});
        if(choice.response!==1)return null;
      }
      const extension=format==='protected'?'mncookies':format==='json'?'json':format==='netscape'?'txt':'b64';
      const filters=[{name:format==='protected'?'Cookies protegidos do perfil':format,extensions:[extension]}];
      const path=action==='export'
        ? (await dialog.showSaveDialog(parent,{title:'Exportar cookies de '+name,defaultPath:id+'.'+extension,filters})).filePath
        : (await dialog.showOpenDialog(parent,{title:'Restaurar cookies em '+name,properties:['openFile'],filters})).filePaths[0];
      if(!path)return null;
      return await this.external.archiveCookies(id,path,action,cookieScope,format);
    } finally {this.maintainingProfile.delete(id);}
  }
  async resetMedia(input:unknown,parent:BrowserWindow) {
    const profile=this.closedExternalProfile(input);
    this.maintainingProfile.add(profile.id);
    try {
      const choice=await dialog.showMessageBox(parent,{type:'question',title:'Restaurar decisões de mídia',
        message:'Restaurar as decisões de câmera e microfone de “'+profile.name+'”?',
        detail:'Os sites voltarão a pedir acesso quando a configuração do perfil for Perguntar.',
        buttons:['Cancelar','Restaurar decisões'],defaultId:0,cancelId:0,noLink:true});
      if(choice.response!==1)return false;
      await this.external.resetMedia(profile.id);
      return true;
    } finally {this.maintainingProfile.delete(profile.id);}
  }

  edit(id: unknown, input: unknown) {
    const profile = this.available(id);
    this.store.edit(profile.id, input);
    this.inspectors.get(profile.id)?.window.setTitle('Fingerprint · ' + this.store.get(profile.id).name);
    const current = this.windows.get(profile.id);
    if (current) {
      current.profile.name = this.store.get(profile.id).name;
      updateGuestTitle(current.window, current.profile.name);
    }
  }
  duplicate(id: unknown) { return this.store.duplicate(this.available(id).id); }

  automationContext(input:unknown){
    const profile=this.available(input);
    if(this.store.workspace!=='advanced' || profile.engine!=='privacy160')throw Error('Controle integrado disponível somente para os perfis Chromium do modo Avançado.');
    return this.external.automationContext(profile.id);
  }
  async closeAutomation(input:unknown,context:BrowserContext){
    const profile=this.available(input);
    if(this.store.workspace!=='advanced'||profile.engine!=='privacy160')throw Error('O controle da sessão pertence ao modo Avançado.');
    await this.external.closeAutomation(profile.id,context);
  }
  profileDirectory(input:unknown){return this.external.folder(this.available(input).id);}
  ensureExternalEngineIdle(binary:string){return this.external.ensureAllIdle(binary);}
  normalInspector(input:unknown){return this.external.normalInspector(this.available(input).id);}
  private requireNavigationEngine(engine:string){
    if(engine!=='privacy160')throw Error('Este perfil Electron está arquivado. Seus dados permanecem no armazenamento original.');
  }
  async open(input: unknown, parent: BrowserWindow, mode:'normal'|'laboratory',options:ProfileLaunchOptions={}) {
    const profile = this.available(input);
    this.requireNavigationEngine(profile.engine);
    return this.external.open(profile,mode,false,options);
  }

  async extensionDetails(input:unknown,id:unknown){
    const profile=this.available(input);
    if(profile.engine!=='privacy160'||typeof id!=='string'||!/^[a-p]{32}$/.test(id))throw Error('Extensão inválida.');
    await this.external.nativeSettings(profile,'extensions',id);
  }
  async visitExtension(input:unknown,id:unknown){
    const profile=this.available(input);
    if(profile.engine!=='privacy160'||typeof id!=='string'||!/^[a-p]{32}$/.test(id)||!this.store.extensionLibrary(profile.id).some(row=>row.id===id&&row.assigned))throw Error('Atribua a extensão ao perfil antes de abrir a loja.');
    await this.external.nativeSettings(profile,'extensionStore',id);
  }
  async nativeSettings(input:unknown,section:unknown) {
    const profile=this.available(input);
    if(profile.engine!=='privacy160' || (section!=='extensions' && section!=='siteData' && section!=='loadExtension' && section!=='refreshExtensions' && section!=='extensionStore' && section!=='location'))
      throw Error('Seção nativa indisponível.');
    await this.external.nativeSettings(profile,section);
  }

  async inspect(input: unknown, parent: BrowserWindow) {
    const profile = this.available(input);
    this.requireNavigationEngine(profile.engine);
    return this.external.inspect(profile);
  }

  close(input: unknown) {
    const profile = this.available(input);
    if (profile.engine === 'privacy160') return this.external.close(profile.id);
    this.windows.get(profile.id)?.window.close();
  }

  async remove(input: unknown, parent: BrowserWindow, confirmedInStudio=false) {
    const profile = this.available(input);
    if (this.external.active(profile.id) || this.windows.has(profile.id)) throw new Error('Feche a janela do perfil antes de excluí-lo.');
    this.confirming.add(profile.id);
    try {
      if(!confirmedInStudio){
      const choice = await dialog.showMessageBox(parent, { type: 'warning', title: 'Excluir perfil',
        message: 'Excluir o perfil “' + profile.name + '”?',
        detail: 'Os dados de navegação e as configurações deste perfil serão apagados.',
        buttons: ['Cancelar', 'Excluir perfil'], defaultId: 0, cancelId: 0, noLink: true });
      if (choice.response !== 1) return false;
      }
      this.inspectors.get(profile.id)?.window.destroy();
      if(profile.engine==='privacy160')await this.external.ensureIdle(profile.id);
      this.store.markDeleting(profile.id);
      this.changed();
      await this.purge(profile.id);
      return true;
    } finally { this.confirming.delete(profile.id); }
  }

  async removeAutomationProfile(input:unknown){
    if(this.store.workspace!=='advanced')throw Error('A exclusão em lote pertence ao modo Avançado.');
    const profile=this.available(input);
    if(this.external.active(profile.id)||this.windows.has(profile.id))throw Error('Feche o perfil antes de excluí-lo.');
    this.confirming.add(profile.id);
    try{
      this.inspectors.get(profile.id)?.window.destroy();
      if(profile.engine==='privacy160')await this.external.ensureIdle(profile.id);
      this.store.markDeleting(profile.id);this.changed();
      await this.purge(profile.id);return true;
    }finally{this.confirming.delete(profile.id);}
  }
  private async purge(id: string) {
    if (this.store.deletingExternal(id)) {
      await this.external.ensureIdle(id);
      await rm(this.external.folder(id), {recursive:true, force:true, maxRetries:4});
      this.store.finishDeletion(id);
      this.proxies.forget(id);
      return;
    }
    const ses = browsingSession(this.store.partition(id));
    await ses.closeAllConnections();
    await ses.clearData();
    await ses.clearAuthCache();
    this.store.finishDeletion(id);
    this.proxies.forget(id);
    this.sessions.delete(id);
  }
  async recoverDeletions() {
    for (const id of this.store.pending()) {
      try { await this.purge(id); } catch { log('profile-purge-pending'); }
    }
  }
  resumeAfterCancelledQuit(){this.external.resumeAfterCancelledQuit();}
  async flush() {
    await this.external.shutdown();
    await Promise.all([...this.sessions.values()].map(ses => {
      ses.flushStorageData();
      return ses.cookies.flushStore();
    }));
  }
}
