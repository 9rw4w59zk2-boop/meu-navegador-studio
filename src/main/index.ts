import {registerAdvanced} from './advanced/index';
import {advancedMediaScheme} from './advanced/ia/galeria';
import {ensureWorkspace,workspaceRoot,WorkspacePreference} from './workspace-paths';
import {provisionEngines} from './studio/bundled-engines';
import {registerQa} from './studio/qa-ipc';
import {registerUpdater} from './studio/updater';
import {registerStudio} from './studio/ipc';
import {registerWindowsBrand,windowIcon} from './windows-brand';
import {availableParallelism,totalmem} from 'node:os';
import {cpuLimits,memoryLimits} from '../shared/identity';
import {endpointOf} from './proxy-manager';
import { app, BrowserWindow, dialog, ipcMain, protocol, Tray, Menu, type IpcMainInvokeEvent } from 'electron';
import { openSync, existsSync, mkdirSync } from 'node:fs';
import {writeFile,readFile,stat} from 'node:fs/promises';
import {normalizeCatalogExport} from '../shared/catalog-export';
import { execFile } from 'node:child_process';
import { dirname, join } from 'node:path';
import { installedPrivacyVersion,installedRuntimeInventory } from './external-engine';
import { channels, type Runtime } from '../shared/bridge';
import {CompatibilityEngine,compatibilityCatalog,defaultCompatibilityId} from './compatibility-engine';
import {ManagedPackages} from './managed-packages';
import {verifyEnginePackage} from './engine-package';
import {readExtensionManifest} from './extension-review';
import {parseBackupVerification} from '../shared/backup-check';
import {preparePackage,validateSource} from './engine-download.mjs';
import {parseExpectedHash} from '../shared/engine-package';
import {buildEngineInventory} from '../shared/engine-inventory';
import { home, registerLocalUI } from './local-ui';
import { openTemporary } from './navigation';
import { ProfileStore } from './profile-store';
import { ProfileManager } from './profile-manager';
import { log } from './log';
import {checkCatalog} from './catalog-session';
import {parseIncognitonCsv,csvReferencePrivacy} from '../shared/incogniton-import';
import {auditIdentityPolicy,compareIdentityPolicies} from './identity-policy-audit';
import {assessAdvancedWebGLBatch} from './advanced-webgl-report';
import type {WebGLNativeProbe} from './advanced-webgl-probe';
import type {ProxyAuth} from '../shared/proxy';
import type {Settings,CreationOptions} from '../shared/profiles';

if (app.isPackaged || !app.commandLine.hasSwitch('user-data-dir')) {
  // Optional and explicit test-only isolation for the candidate portable EXE.
  // Default production user data remains unchanged if this variable is absent.
  const candidate = process.env.STUDIO_LAB_USER_DATA;
  const lab = candidate && process.platform === 'win32' && /^[a-zA-Z]:[\\/]/.test(candidate)
    ? candidate : join(process.env.LOCALAPPDATA ?? app.getPath('appData'), 'Meu Navegador Studio');
  mkdirSync(lab,{recursive:true});
  app.setPath('userData',lab);
  app.setPath('sessionData',lab);
}

registerWindowsBrand();
app.enableSandbox();
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true } },advancedMediaScheme]);
let shell: BrowserWindow | null = null;

function trustedWindow(event: IpcMainInvokeEvent): BrowserWindow {
  const frame = event.senderFrame;
  if (!shell || shell.isDestroyed() || event.sender !== shell.webContents ||
      !frame || frame !== event.sender.mainFrame || frame.url !== home) throw new Error('Origem IPC inválida.');
  return shell;
}

async function start() {
  if (app.isPackaged) {
    try { await provisionEngines(app.getPath('userData'),process.resourcesPath); }
    catch { dialog.showErrorBox('Motores do Studio','Não foi possível preparar os motores incluídos. Confira o espaço em disco e as permissões da pasta de dados do Studio. Os motores existentes foram preservados.'); }
  }
  registerLocalUI();
  registerStudio(trustedWindow);
  registerQa(trustedWindow);
  const externalVersion = installedPrivacyVersion;
  let panelClosing = false;
  const notifyProfiles=(channel:string)=>()=>{
    if(!panelClosing && shell && !shell.isDestroyed() && !shell.webContents.isDestroyed())shell.webContents.send(channel);
  };
  const changed=notifyProfiles('profiles:changed');
  const advancedChanged=notifyProfiles('advanced-profiles:changed');
  ipcMain.handle('catalog:measure',(event,key:unknown,workspace:unknown='normal')=>{
    trustedWindow(event);
    if(workspace!=='normal'&&workspace!=='advanced')throw Error('Modo inválido.');
    return checkCatalog(key,workspace);
  });
  const base=ensureWorkspace(app.getPath('userData'),'normal');
  const advancedRoot=workspaceRoot(base,'advanced');
  const workspacePreference=new WorkspacePreference(base);
  ipcMain.handle('workspace:current',event=>{trustedWindow(event);return workspacePreference.current();});
  ipcMain.handle('workspace:select',(event,mode:unknown)=>{
    const window=trustedWindow(event),selected=workspacePreference.select(mode);
    window.webContents.send('workspace:changed',selected);return selected;
  });
  const store = new ProfileStore(join(base,'perfis.sqlite'),'normal');
  const profiles = new ProfileManager(store, changed);
  ipcMain.handle('normal:import-incogniton-csv',async(event)=>{
    const parent=trustedWindow(event);
    const selected=await dialog.showOpenDialog(parent,{
      title:'Importar perfis Incogniton (CSV)',
      properties:['openFile'],
      filters:[{name:'Perfis CSV',extensions:['csv']}]
    });
    if(selected.canceled||selected.filePaths.length!==1)return null;
    const file=selected.filePaths[0];
    if(!file.toLowerCase().endsWith('.csv'))throw Error('Selecione um arquivo CSV.');
    if((await stat(file)).size>3_000_000)throw Error('O CSV excede 3 MB.');
    const parsed=parseIncognitonCsv(await readFile(file,'utf8'));
    const sample=parsed.rows.slice(0,5).map(row=>row.name).join(', ');
    const warning=parsed.ignoredColumns.length
      ? 'Colunas adicionais não transferidas: '+parsed.ignoredColumns.join(', ').slice(0,450)+'.'
      : 'Nenhuma coluna adicional identificada.';
    const confirmation=await dialog.showMessageBox(parent,{
      type:'warning',
      title:'Confirmar importação Incogniton',
      message:'Importar até '+parsed.rows.length+' perfis no Modo Normal?',
      detail:'Prévia: '+sample+(parsed.rows.length>5?'…':'')+'\n\n'
        +'Serão importados nome e grupo. Você escolherá separadamente se deseja trazer proxies, atribuir fingerprints e aplicar os ajustes manuais da referência. '
        +'Você poderá optar por atualizar apenas proxy/fingerprint de perfis já existentes. '
        +'Credenciais do proxy serão protegidas pelo Windows. Cookies, sessões, histórico, extensões e fingerprints proprietárias não são transferidos.\n\n'
        +warning+'\n\nO arquivo original não será alterado.',
      buttons:['Cancelar','Importar novos','Importar novos e atualizar existentes'],defaultId:0,cancelId:0,noLink:true
    });
    if(confirmation.response===0)return null;
    const updateExisting=confirmation.response===2;
    // Independent opt-ins: a plain Incogniton CSV rarely contains Studio IDs.
    // Choosing fingerprints enables automatic distinct IDs without editing CSV.
    async function optIn(message:string,detail:string){
      const choice=await dialog.showMessageBox(parent,{type:'question',
        title:'Opções da importação Incogniton',message,detail,
        buttons:['Não','Sim'],defaultId:1,cancelId:0,noLink:true});
      return choice.response===1;
    }
    const includeProxies=await optIn('Importar os proxies do CSV?',
      'Usar endereço, porta, usuário e senha por perfil quando estiverem no arquivo. Credenciais serão protegidas no Windows. Nenhum proxy será inventado.');
    const assignFingerprints=await optIn('Atribuir uma fingerprint para cada perfil?',
      'Usar IDs exclusivos, quando disponíveis, do catálogo instalado do Chromium 160. A coluna studio_fingerprint_id permite escolher um ID específico; sem ela, a escolha será automática.');
    const applyReferencePrivacy=await optIn('Aplicar os ajustes de privacidade da sua referência Normal?',
      'WebRTC: Alterado; Canvas 2D: Noise; AudioContext: Noise; WebGL Image: Off; WebGL Metadata: Real; WebGPU: Real. Fuso horário do CSV será mantido.');
    // Confirmed import never overwrites existing profiles. Assign a distinct
    // verified catalog ID to each "auto" row while the supply lasts.
    const existingProfiles=new Map(store.list().map(p=>[p.name.trim().toLocaleLowerCase('pt-BR'),p]));
    const seen=new Set<string>();
    const rows=parsed.rows.filter(row=>{
      const name=row.name.trim().toLocaleLowerCase('pt-BR');
      if(seen.has(name))return false;
      seen.add(name);
      return updateExisting || !existingProfiles.has(name);
    });
    const needsCatalog=assignFingerprints && rows.length>0;
    const pool=needsCatalog?await checkCatalog('primary','normal'):null;
    const available=pool
      ?pool.eligible.filter(e=>!pool.supportsIndividualHardware || !!(e.manual.limits&&e.hardware))
      :[];
    const allowed=new Set(available.map(e=>e.id));
    const previouslyUsed=new Set(store.list().map(p=>p.catalogReference).filter((id):id is string=>!!id));
    const shuffled=[...available.map(e=>e.id).filter(id=>!previouslyUsed.has(id))];
    for(let i=shuffled.length-1;i>0;i--){
      const j=Math.floor(Math.random()*(i+1));
      [shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];
    }
    const remaining=[...available.map(e=>e.id).filter(id=>previouslyUsed.has(id))];
    const choices=[...shuffled,...remaining];
    const reserved=new Set(assignFingerprints?rows.map(row=>row.fingerprintId).filter((id):id is string=>!!id&&id!=='auto'):[]);
    for(const id of reserved)if(!allowed.has(id))
      throw Error('O fingerprint '+id+' não está disponível no catálogo verificado do Chromium 160.');
    const autoChoices=choices.filter(id=>!reserved.has(id));
    let next=0,created=0,updated=0,skipped=parsed.rows.length-rows.length,fingerprintsAssigned=0;
    const failures:string[]=[];
    for(const row of rows){
      let ticket:string|null=null;
      try{
        const selectedId=!assignFingerprints?null:row.fingerprintId&&row.fingerprintId!=='auto'
          ?row.fingerprintId:autoChoices.length?autoChoices[next++%autoChoices.length]:null;
        if(assignFingerprints&&!selectedId)
          throw Error('Nenhum fingerprint compatível disponível para a atribuição automática.');
        let endpoint:import('../shared/proxy').ProxyEndpoint|null=null;
        let auth:ProxyAuth='none';
        if(includeProxies&&row.proxyUrl){
          const credentials=row.proxyUsername&&row.proxyPassword
            ?{username:row.proxyUsername,password:row.proxyPassword}:null;
          if(credentials&&row.proxyUrl.includes('@'))
            throw Error('Proxy contém credenciais duplicadas na URL e nas colunas de usuário/senha.');
          // Incogniton may export a plain host:port instead of a URI.
          // Normalize only for the credential staging flow, never log the URL.
          const normalized=/^[a-z][a-z0-9+.-]*:\/\//i.test(row.proxyUrl)
            ?row.proxyUrl:'http://'+row.proxyUrl;
          const raw=credentials
            ?normalized.replace('://','://'+encodeURIComponent(credentials.username)+':'+encodeURIComponent(credentials.password)+'@')
            :normalized;
          const staged=profiles.paste.stage(raw)[0];
          endpoint=endpointOf({scheme:staged.scheme??'http',host:staged.host,port:staged.port});
          if(staged.ticket){ticket=staged.ticket;auth={ticket};}
        }
        const prior=existingProfiles.get(row.name.trim().toLocaleLowerCase('pt-BR'));
        if(prior){
          if(includeProxies&&row.proxyUrl&&endpoint){
            const saved=await profiles.setProxy(prior.id,endpoint,auth,parent);
            if(!saved)throw Error('A configuração de proxy foi cancelada.');
          }
          if(selectedId){await profiles.assignImportedCatalog(prior.id,selectedId);fingerprintsAssigned++;}
          if(applyReferencePrivacy){
            const current=store.identity(prior.id).requested;
            profiles.setIdentity(prior.id,csvReferencePrivacy(current));
          }
          if((includeProxies&&row.proxyUrl)||selectedId||applyReferencePrivacy)updated++;else skipped++;
        }else{
          const id=await profiles.createConfigured({name:row.name,group:row.group,home:'',tags:'',engine:'privacy160'},
            {identity:applyReferencePrivacy?csvReferencePrivacy(row.identity):row.identity,
              proxy:{endpoint,auth,observer:null,rotation:null},
              sharedLock:false,...(selectedId?{catalog:{mode:'manual' as const,id:selectedId}}:{})},parent);
          // The catalog records GPU labels separately; the user explicitly
          // requested native WebGL metadata rather than the catalog mask.
          if(applyReferencePrivacy && selectedId)
            profiles.setIdentity(id,csvReferencePrivacy(store.identity(id).requested));
          created++;
          if(selectedId)fingerprintsAssigned++;
        }
      }catch(error){
        // Never include CSV proxy URLs or credentials in an error dialog.
        failures.push('Linha '+row.sourceRow+' ('+row.name+'): não foi possível validar ou salvar proxy/fingerprint.');
        log('incogniton-row-failure:'+row.sourceRow+':'+(error instanceof Error?error.name:'unknown'));
      }finally{if(ticket)profiles.paste.discard(ticket);}
    }
    changed();
    return {created,updated,skipped,fingerprintsAssigned,unmapped:parsed.ignoredColumns,failed:failures.length,
      errors:failures.slice(0,20)};
  });

  let advancedStore:ProfileStore|undefined,advancedProfiles:ProfileManager|undefined;
  const advancedUnavailable='O modo Avançado não conseguiu carregar seus dados. Os arquivos foram preservados; o modo Normal continua disponível.';
  try{
    ensureWorkspace(base,'advanced');
    advancedStore=new ProfileStore(join(advancedRoot,'perfis.sqlite'),'advanced');
    advancedProfiles=new ProfileManager(advancedStore,advancedChanged);
  }catch{log('advanced-catalog-unavailable');advancedStore?.close();advancedStore=undefined;}
  ipcMain.handle('identity:compare-export',async(event)=>{
    const parent=trustedWindow(event);
    if(!advancedStore)throw Error('Catálogo do Avançado indisponível.');
    const normal=store.list().filter(profile=>profile.engine==='privacy160').map(profile=>({
      profileId:profile.id,name:profile.name,
      policy:auditIdentityPolicy(store.identity(profile.id).requested)
    }));
    const advanced=advancedStore.list().filter(profile=>profile.engine==='privacy160').map(profile=>({
      profileId:profile.id,name:profile.name,fingerprint:profile.catalogReference??null,
      policy:auditIdentityPolicy(advancedStore!.identity(profile.id).requested)
    }));
    // Only compare a saved Normal reference configured with WebGL Mask.
    // Do not silently substitute a declared-label or automatic identity.
    const references=normal.filter(row=>row.policy.mode==='manual' && row.policy.webglMetadata==='mask');
    const compared=advanced.map(row=>({
      ...row,referenceAvailable:references.length>0,
      differences:references.length?compareIdentityPolicies(references[0].policy,row.policy):null
    }));
    const decision=await dialog.showSaveDialog(parent,{
      title:'Comparar políticas Normal e Avançado',
      defaultPath:'Studio-comparacao-identidades-'+Date.now()+'.json',
      filters:[{name:'JSON',extensions:['json']}]});
    if(decision.canceled||!decision.filePath)return false;
    if(!decision.filePath.toLowerCase().endsWith('.json'))throw Error('Use arquivo JSON.');
    await writeFile(decision.filePath,JSON.stringify({
      schema:'studio-identity-policy-comparison-v1',createdAt:new Date().toISOString(),
      scope:'configurações salvas, não comprovação de aplicação no Chromium',
      reference:references[0]??null,
      referenceCandidates:references.map(x=>({profileId:x.profileId,name:x.name})),
      normal,advanced:compared,
      limitations:['Comparação documental das políticas salvas: não lê argumentos reais do processo.',
        'Não mede superfícies do navegador nem atribui causa aos alertas Jungle/Diver.',
        'A referência é o primeiro perfil Normal salvo com Mask; confirme se é o perfil usado no teste.']
    },null,2)+'\n',{flag:'wx',mode:0o600});
    return true;
  });
  ipcMain.handle('catalog:export-test',async(event,workspace:unknown)=>{
    const parent=trustedWindow(event);
    if(workspace!=='normal'&&workspace!=='advanced')throw Error('Modo do relatório inválido.');
    const target=workspace==='normal'?store:advancedStore;
    if(!target)throw Error('Catálogo do Avançado indisponível.');
    const manager=workspace==='advanced'?advancedProfiles:undefined;
    const profiles=target.list().filter(p=>!!p.catalogReference);
    const records=await Promise.all(profiles.map(async p=>{
      const requested=target.identity(p.id).requested;
      const savedPolicy=auditIdentityPolicy(requested);
      const launch=manager?manager.launchPolicyAudit(p.id):{status:'unavailable' as const,switches:[]};
      let observed:(WebGLNativeProbe&{[key:string]:unknown})|null=null,observationStatus='perfil não medido';
      if(manager){
        try{
          const context=await manager.automationContext(p.id);
          const page=context.pages().find(x=>!x.isClosed() && x.url().startsWith('https://pixelscan.net/'))||
            context.pages().find(x=>!x.isClosed() && x.url().startsWith('https://'))||
            context.pages().find(x=>!x.isClosed());
          if(page){
            observed=await page.evaluate(async()=>{
              const read=(mode:'webgl'|'webgl2')=>{
                const gl=document.createElement('canvas').getContext(mode) as WebGLRenderingContext|WebGL2RenderingContext|null;
                if(!gl)return null;
                const ext=gl.getExtension('WEBGL_debug_renderer_info');
                const result={extension:!!ext,vendor:gl.getParameter(gl.VENDOR),
                  renderer:gl.getParameter(gl.RENDERER),
                  unmaskedVendor:ext?gl.getParameter(ext.UNMASKED_VENDOR_WEBGL):null,
                  unmaskedRenderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):null,
                  maxTextureSize:gl.getParameter(gl.MAX_TEXTURE_SIZE)};
                gl.getExtension('WEBGL_lose_context')?.loseContext();
                return result;
              };
              let gpu:unknown=null;
              try{
                const adapter=await navigator.gpu?.requestAdapter();
                if(adapter)gpu={vendor:adapter.info.vendor,architecture:adapter.info.architecture,
                  maxTextureDimension2D:adapter.limits.maxTextureDimension2D};
              }catch{}
              return {cpu:navigator.hardwareConcurrency,ram:(navigator as Navigator&{deviceMemory?:number}).deviceMemory??null,
                screen:{width:screen.width,height:screen.height},language:navigator.language,
                timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,userAgent:navigator.userAgent,
                webdriver:navigator.webdriver,webgl:read('webgl'),webgl2:read('webgl2'),webgpu:gpu};
            });
            observationStatus='medido por script local na página do perfil';
          }
        }catch{observationStatus='leitura indisponível no perfil aberto';}
      }
      return {profileId:p.id,name:p.name,fingerprint:p.catalogReference!,savedPolicy,launch,requested:{
        hardware:requested.mode==='manual'?requested.hardware:null,
        display:requested.mode==='manual'?requested.display:null,
        languages:requested.mode==='manual'?requested.languages:[],
        timeZone:requested.mode==='manual'?requested.referenceTimeZone:null,
        webglLabels:requested.mode==='manual'?requested.webglLabels??null:null,
        graphics:requested.mode==='manual'?requested.graphics:null
      },observed,observationStatus};
    }));
    const assessment=workspace==='advanced'?assessAdvancedWebGLBatch(records):null;
    const decision=await dialog.showSaveDialog(parent,{
      title:'Exportar teste de fingerprints',defaultPath:'Studio-fingerprints-'+workspace+'-'+Date.now()+'.json',
      filters:[{name:'JSON',extensions:['json']}]});
    if(decision.canceled||!decision.filePath)return false;
    if(!decision.filePath.toLowerCase().endsWith('.json'))throw Error('Use arquivo JSON.');
    await writeFile(decision.filePath,JSON.stringify({
      schema:'studio-fingerprint-trial-v2',workspace,measuredAt:new Date().toISOString(),
      note:'Inclui politicas salvas, argumentos de politica capturados no spawn e leitura JS quando disponivel. Nao comprova propriedades inacessiveis nem explica IPhey/Pixelscan.',
      ...(assessment?{validation:assessment.status,summary:assessment.summary}:{}),
      profiles:assessment?assessment.profiles:records
    },null,2)+'\n',{flag:'wx',mode:0o600});
    return true;
  });
  const compatibilityEngines=new Map(compatibilityCatalog.map(release=>[release.id,new CompatibilityEngine(base,store,release,base,changed)]));
  const advancedCompatibilityEngines=new Map(advancedStore?compatibilityCatalog.map(release=>[release.id,new CompatibilityEngine(advancedRoot,advancedStore!,release,base,advancedChanged)] as const):[]);
  const allCompatibilityEngines=[...compatibilityEngines.values(),...advancedCompatibilityEngines.values()];
  ipcMain.handle('workspace:running',event=>{
    trustedWindow(event);
    const normal=profiles.runningCount()+[...compatibilityEngines.values()].reduce((n,engine)=>n+engine.runningCount(),0);
    const advanced=advancedProfiles?advancedProfiles.runningCount()+[...advancedCompatibilityEngines.values()].reduce((n,engine)=>n+engine.runningCount(),0):null;
    return {normal,advanced,...(advanced===null?{errors:{advanced:advancedUnavailable}}:{})};
  });
  for(const [channel,engines] of [[channels.compatibilityEngine,compatibilityEngines],['advanced:compatibility-engine',advancedCompatibilityEngines]] as const)
  ipcMain.handle(channel,async(event,action:unknown,input:unknown,key:unknown=defaultCompatibilityId)=>{
    const parent=trustedWindow(event);
    if(channel==='advanced:compatibility-engine'&&!advancedStore)throw Error(advancedUnavailable);
    if((action==='remove'||action==='repair')&&!advancedStore)throw Error('Não foi possível verificar os perfis do Avançado. A manutenção dos motores foi adiada.');
    const compatibility=typeof key==='string'&&engines.get(key);
    if(!compatibility)throw Error('Versão desconhecida no catálogo de compatibilidade.');
    if(action==='remove'||action==='repair')await Promise.all([profiles.ensureExternalEngineIdle(compatibility.inventoryComponent.file),advancedProfiles?.ensureExternalEngineIdle(compatibility.inventoryComponent.file)]);
    let selected:string|undefined;
    if(action==='import'||action==='repair'){
      const choice=await dialog.showOpenDialog(parent,{title:'Selecionar ZIP do motor escolhido',properties:['openFile'],filters:[{name:'ZIP',extensions:['zip']}]});
      if(choice.canceled)return compatibility.status();
      selected=choice.filePaths[0];
      if(!selected)throw Error('Pacote indisponível.');
    }
    let last=0,timer:NodeJS.Timeout|undefined,pending:{bytes:number;total:number|null}|undefined;
    function publish(){
      clearTimeout(timer);timer=undefined;
      if(pending && !parent.isDestroyed())
        parent.webContents.send(channels.engineDownloadProgress,pending.bytes,pending.total,key);
      pending=undefined;last=Date.now();
    }
    try{
      return await compatibility.run(action,input,(bytes,total)=>{
        pending={bytes,total};
        const delay=200-(Date.now()-last);
        if(delay<=0 || bytes===total)publish();
        else timer??=setTimeout(publish,delay);
      },selected);
    }finally{if(pending)publish();else clearTimeout(timer);}
  });
  await Promise.all([profiles.recoverDeletions(),advancedProfiles?.recoverDeletions()]);
  const operationsFor=(profiles:ProfileManager,store:ProfileStore)=> ({
    stageProxyPaste:(_parent:BrowserWindow,line:unknown)=>profiles.paste.stage(line),
    discardProxyPaste:(_parent:BrowserWindow,ticket:unknown)=>profiles.paste.discard(ticket),
    getMedia:(_parent:BrowserWindow,id:unknown)=>store.media(id),
    setMedia:(_parent:BrowserWindow,id:unknown,policy:unknown)=>profiles.setMedia(id,policy),
    resetMedia:(parent:BrowserWindow,id:unknown)=>profiles.resetMedia(id,parent),
    getIdentity: (_parent: BrowserWindow, id: unknown) => store.identity(id).requested,
    setIdentity: (_parent: BrowserWindow, id: unknown, settings: unknown) => profiles.setIdentity(id, settings),
    replaceCatalog:(_parent:BrowserWindow,id:unknown,choice:unknown)=>profiles.replaceCatalog(id,choice as import('../shared/fingerprint-pool').CatalogChoice),
    assignMissingCatalog:(_parent:BrowserWindow,ids:unknown)=>profiles.assignMissingCatalog(ids),
    inspect: (parent: BrowserWindow, id: unknown) => profiles.inspect(id, parent),
    revealProxyCredentials: (_parent: BrowserWindow,id:unknown)=>profiles.revealProxyCredentials(id),
    setProxy: (parent: BrowserWindow, id: unknown, endpoint: unknown, choice: unknown) =>
      profiles.setProxy(id, endpoint, choice as ProxyAuth, parent),
    setSharedLock:(_parent:BrowserWindow,id:unknown,enabled:unknown)=>profiles.setSharedLock(id,enabled),
    rotationOrigin: (_parent:BrowserWindow,id:unknown)=>store.rotationOrigin(store.get(id).id)??null,
    setRotationOrigin: (_parent:BrowserWindow,id:unknown,value:unknown)=>profiles.setRotationOrigin(id,value),
    rotationAuthorization:(parent:BrowserWindow,id:unknown,action:unknown)=>profiles.rotationAuthorization(id,action,parent),
    renewProxy: (_parent:BrowserWindow,id:unknown)=>profiles.renewProxy(id),
    standby: (_parent:BrowserWindow,id:unknown)=>store.standby(store.get(id).id),
    extensions:(_parent:BrowserWindow,id:unknown,change:unknown)=>profiles.extensions(id,change),
    editableCookies:(_parent:BrowserWindow,id:unknown,scope:unknown)=>profiles.editableCookies(id,scope),
    removeCookie:(parent:BrowserWindow,id:unknown,token:unknown,scope:unknown)=>profiles.removeCookie(id,token,scope,parent),
    changeCookie:(_parent:BrowserWindow,id:unknown,token:unknown,value:unknown,scope:unknown)=>profiles.changeCookie(id,token,value,scope),
    cookieArchive: (parent:BrowserWindow,id:unknown,action:unknown,scope:unknown,format:unknown)=>profiles.cookieArchive(id,action,parent,scope,format),
    setIpObserver: (_parent:BrowserWindow,id:unknown,url:unknown)=>profiles.setIpObserver(id,url),
    setStartupRoute: (_parent:BrowserWindow,id:unknown,mode:unknown)=>profiles.setStartupRoute(id,mode),
    updateStandby: (_parent:BrowserWindow,id:unknown,action:unknown)=>profiles.updateStandby(id,action),
    extensionLibrary: (_parent:BrowserWindow,id:unknown) => store.extensionLibrary(id),
    extensionDetails:(_parent:BrowserWindow,id:unknown,extension:unknown)=>profiles.extensionDetails(id,extension),
    visitExtension: (_parent:BrowserWindow,id:unknown,extension:unknown) => profiles.visitExtension(id,extension),
    forgetExtension: (_parent:BrowserWindow,id:unknown) => store.forgetExtension(id),
    registerExtension: (_parent:BrowserWindow,id:unknown,name:unknown) => store.registerExtension(id,name),
    assignExtensions: (_parent:BrowserWindow,id:unknown,ids:unknown) => store.assignExtensions(id,ids),
    reconnectStandby:(parent:BrowserWindow,id:unknown)=>profiles.reconnectStandby(id,parent),
    importEndpoints: (_parent:BrowserWindow,items:unknown) => {
      if(!Array.isArray(items)||items.length>100)throw Error('Importe até 100 endereços por vez.');
      return store.importEndpoints(items.map(endpointOf));
    },
    proxyLibrary: () => store.proxyLibrary(),
    changeProxyLibrary: (_parent:BrowserWindow,endpoint:unknown,action:unknown) =>
      store.changeProxyLibrary(endpointOf(endpoint),action),
    nativeSettings: (_parent:BrowserWindow,id:unknown,section:unknown) => profiles.nativeSettings(id,section),
    testDraftProxy:(parent:BrowserWindow,id:unknown,engine:unknown,draft:unknown)=>profiles.testDraftProxy(parent,id,engine,draft as import('../shared/proxy').ProxyDraft),
    testProxy: (_parent: BrowserWindow, id: unknown, route?:unknown) => profiles.testProxy(id,route),
    list: () => profiles.list(),
    create: async (parent: BrowserWindow, settings: unknown, options:unknown) => {
      const selection = settings as Partial<import('../shared/profiles').Settings> | null;
      if (!selection || selection.engine!==undefined && selection.engine!=='privacy160') throw Error('Novos perfis exigem Chromium 160.0.8176.0.');
      settings={...selection,engine:'privacy160'};
      if (selection.requiredChromium !== undefined) {
        const installed = await externalVersion();
        if (!installed || selection.requiredChromium !== installed) throw Error('A versão escolhida não está instalada para este motor.');
      }
      return options===undefined ? store.create(settings) : profiles.createConfigured(settings as Settings,options as CreationOptions,parent);
    },
    edit: (_parent: BrowserWindow, id: unknown, settings: unknown) => profiles.edit(id, settings),
    duplicate: (_parent: BrowserWindow, id: unknown) => profiles.duplicate(id),
    remove: (parent: BrowserWindow, id: unknown) => profiles.remove(id, parent),
    removeConfirmed: (parent: BrowserWindow, id: unknown) => profiles.remove(id,parent,true),
    openNormal: (parent:BrowserWindow,id:unknown)=>profiles.open(id,parent,'normal'),
    normalInspector: (_parent:BrowserWindow,id:unknown)=>profiles.normalInspector(id),
    openLaboratory: (parent: BrowserWindow, id: unknown) => profiles.open(id, parent,'laboratory'),
    close: (_parent: BrowserWindow, id: unknown) => profiles.close(id)
  });
  for(const [prefix,manager,catalog,notify] of [['profiles',profiles,store,changed],['advanced-profiles',advancedProfiles,advancedStore,advancedChanged]] as const)
  for (const [name, action] of Object.entries(operationsFor(manager??profiles,catalog??store))) {
    ipcMain.handle(prefix+':' + name, async (event, first: unknown, second: unknown, third: unknown, fourth: unknown) => {
      const parent = trustedWindow(event);
      // The fallback supplies action names only; it can never route an unavailable scope to Normal.
      if(!manager||!catalog)throw Error(advancedUnavailable);
      const result = await action(parent, first, second, third, fourth);
      if (name !== 'extensionLibrary' && name !== 'stageProxyPaste' && name !== 'discardProxyPaste' && name !== 'rotationOrigin' && name !== 'rotationAuthorization' && name !== 'standby' && name !== 'proxyLibrary' && name !== 'list' && name !== 'getIdentity' && name !== 'getMedia') notify();
      return result;
    });
  }
  let flushing = false;
  let flushed = false;
  let quitRequested=false;
  let tray:Tray|undefined;
  let advanced:ReturnType<typeof registerAdvanced>|undefined;
  let finalizationFailure:string|undefined;
  async function flushWorkspaces(){
    finalizationFailure=undefined;
    await advanced?.prepareShutdown();
    const results=await Promise.allSettled([profiles.flush(),advancedProfiles?.flush(),...allCompatibilityEngines.map(engine=>engine.close())]);
    if(results.every(result=>result.status==='fulfilled')){
      try{await advanced?.finalizeShutdown();}
      catch(error){
        finalizationFailure=error instanceof Error?error.message:'A limpeza programada do Avançado não terminou. Confira as tarefas concluídas antes de tentar novamente.';
        throw error;
      }
    }
    return results;
  }
  function resumeWorkspaces(){
    quitRequested=false;
    advanced?.resumeAfterCancelledQuit();
    profiles.resumeAfterCancelledQuit();advancedProfiles?.resumeAfterCancelledQuit();
    for(const engine of allCompatibilityEngines)engine.resumeAfterCancelledQuit();
  }
  app.on('before-quit', event => {
    quitRequested=true;
    if (flushed) return;
    event.preventDefault();
    if (flushing) return;
    flushing = true;
    flushWorkspaces().then(results=>{
      if(results.every(result=>result.status==='fulfilled')){flushed=true;app.quit();return;}
      resumeWorkspaces();
      flushing=false;panelClosing=false;log('profile-flush-failed');
      changed();advancedChanged();
      dialog.showErrorBox('Perfil em uso','Conclua o encerramento da janela do perfil e tente fechar a central novamente.');
    }).catch(()=>{
      resumeWorkspaces();flushing=false;panelClosing=false;changed();advancedChanged();
      dialog.showErrorBox('Encerramento pendente',finalizationFailure??'O Studio não confirmou o encerramento das tarefas. Conclua as operações e tente novamente.');
    });
  });
  const updater=registerUpdater(trustedWindow,async()=>{
    if(flushing)return false;
    flushing=true;panelClosing=true;
    let results:PromiseSettledResult<unknown>[];
    try{results=await flushWorkspaces();}catch{
      resumeWorkspaces();flushing=false;panelClosing=false;changed();advancedChanged();
      if(finalizationFailure)dialog.showErrorBox('Atualização adiada',finalizationFailure);
      return false;
    }
    if(results.every(result=>result.status==='fulfilled')){flushed=true;return true;}
    resumeWorkspaces();
    flushing=false;panelClosing=false;changed();advancedChanged();return false;
  },()=>{
    flushed=false;flushing=false;panelClosing=false;resumeWorkspaces();changed();advancedChanged();
  });
  if(advancedStore&&advancedProfiles){
    try{advanced=registerAdvanced(trustedWindow,{dataDir:advancedRoot,legacyGalleryDir:join(base,'studio-gallery'),profiles:advancedProfiles,store:advancedStore,getWindow:()=>shell,updater});}
    catch(error){log('advanced-service-unavailable '+(error instanceof Error?error.message:String(error)));}
  }
  if(process.env.STUDIO_E2E_OPEN==='1'){
    const resultPath=process.env.STUDIO_E2E_RESULT||'/tmp/studio-e2e-result.json';
    const holdMs=Number(process.env.STUDIO_E2E_HOLD_MS||15000);
    setTimeout(()=>{void (async()=>{
      const result:{ok:boolean;error?:string;aliveMs?:number;profileId?:string;webdriver?:unknown;gpu?:string}={ok:false};
      try{
        if(!advanced||!advancedProfiles||!shell||shell.isDestroyed())
          throw Error('Modo Avançado indisponível.');
        const {validateIdentity}=await import('../shared/identity');
        const gpu={vendor:'Google Inc. (Intel)',renderer:'ANGLE (Intel, HD Graphics E2E)',unmaskedVendor:'Google Inc. (Intel)',unmaskedRenderer:'ANGLE (Intel, HD Graphics E2E)'};
        const identity=validateIdentity({version:1,mode:'manual',languages:[],referenceTimeZone:null,webRTC:'inherit',
          hardware:{cpu:4,memory:8},maskWebgl:true,webglLabels:gpu});
        const id=await advancedProfiles.createConfigured(
          {name:'E2E Linux',group:'E2E',tags:'e2e',home:'https://example.com',engine:'privacy160'},
          {identity,proxy:{endpoint:null,auth:'none',observer:null,rotation:null},sharedLock:false},shell);
        result.profileId=id;
        await advancedProfiles.open(id,shell,'laboratory',{keepActive:true});
        const ctx=await advancedProfiles.automationContext(id);
        const page=ctx.pages()[0]??await ctx.newPage();
        await page.goto('https://example.com',{waitUntil:'domcontentloaded',timeout:20000});
        const probe=await page.evaluate(()=>{
          const canvas=document.createElement('canvas');
          const gl=canvas.getContext('webgl')||canvas.getContext('experimental-webgl');
          const ext=gl&&'getExtension' in gl?(gl as WebGLRenderingContext).getExtension('WEBGL_debug_renderer_info'):null;
          const renderer=gl&&ext?String((gl as WebGLRenderingContext).getParameter(ext.UNMASKED_RENDERER_WEBGL)):null;
          return {
            webdriver:navigator.webdriver,
            hasGl:!!gl,
            hasExt:!!ext,
            gpu:renderer,
          };
        });
        result.webdriver=probe.webdriver;
        result.gpu=probe.gpu??undefined;
        // WebDriver is an observation; its native value depends on how Chromium was opened.
        if(!probe.hasGl)throw Error('WebGL indisponível no motor de teste.');
        if(probe.gpu!==gpu.unmaskedRenderer)throw Error('GPU do fingerprint não aplicada: '+String(probe.gpu)+' (ext='+String(probe.hasExt)+')');
        const started=Date.now();
        for(let i=0;i<Math.ceil(holdMs/1000);i++){
          await new Promise(r=>setTimeout(r,1000));
          const view=advancedProfiles.list().find(p=>p.id===id);
          if(!view || (view as {state?:string}).state!=='open')
            throw Error('Chromium fechou aos '+(i+1)+'s (state).');
          const live=await advancedProfiles.automationContext(id).catch(()=>null);
          if(!live || !live.browser()?.isConnected())
            throw Error('Chromium fechou aos '+(i+1)+'s (browser disconnected).');
          if(live.pages().every(p=>p.isClosed()))
            throw Error('Chromium fechou aos '+(i+1)+'s (todas as abas fechadas).');
        }
        result.aliveMs=Date.now()-started;
        result.ok=true;
        log('studio-e2e-pass '+result.aliveMs+'ms webdriver='+String(probe.webdriver)+' gpu='+probe.gpu);
        await Promise.resolve(advancedProfiles.close(id)).catch(()=>undefined);
      }catch(error){
        result.error=error instanceof Error?error.message:String(error);
        log('studio-e2e-fail '+result.error);
      }
      await writeFile(resultPath,JSON.stringify(result,null,2));
      setTimeout(()=>app.quit(),500);
    })();},2500);
  }
  if(!advanced){
    // A failed Advanced configuration must never make the personal catalogue inaccessible.
    ipcMain.removeHandler('advanced:call');
    ipcMain.handle('advanced:call',event=>{trustedWindow(event);throw Error(advancedUnavailable);});
  }
  app.on('will-quit', () => {
    tray?.destroy();tray=undefined;
    void advanced?.dispose().catch(()=>log('advanced-shutdown-failed'));
    store.close();advancedStore?.close();
  });
  ipcMain.handle(channels.runtime, async (event): Promise<Runtime> => {
    trustedWindow(event);
    return { generatorLimits:{cpu:cpuLimits.filter(n=>n<=availableParallelism()),memory:memoryLimits.filter(n=>n<=totalmem()/2**30)},
      app: app.getVersion(), electron: process.versions.electron,
      privacy160: await externalVersion(), chromium: process.versions.chrome, node: process.versions.node };
  });
  ipcMain.handle(channels.exportReferenceCatalog, async (event, input:unknown) => {
    const parent=trustedWindow(event);
    const json=normalizeCatalogExport(input);
    const selection=await dialog.showSaveDialog(parent,{title:'Salvar catálogo de compatibilidade',defaultPath:'meu-navegador-referencias.json',filters:[{name:'JSON',extensions:['json']}]});
    if(selection.canceled||!selection.filePath)return false;
    // Never overwrite an existing backup or write raw report contents.
    if(!selection.filePath.toLowerCase().endsWith('.json'))throw Error('Escolha um novo arquivo JSON.');
    await writeFile(selection.filePath,json,{encoding:'utf8',flag:'wx',mode:0o600});
    return true;
  });
  ipcMain.handle(channels.engineInventory, async event => {
    trustedWindow(event);
    const components=await installedRuntimeInventory([...compatibilityEngines.values()].map(engine=>engine.inventoryComponent));
    const base=components.find(c=>c.name==='Privacy160');
    const inventory=buildEngineInventory({electron:process.versions.chrome,privacy160:base?.recognized?base.version:null},
      store.versionInventory(),new Date().toISOString());
    return {...inventory,components};
  });
  const packages=new ManagedPackages(join(app.getPath('userData'),'managed-engines'),join(app.getAppPath(),'resources','engine-packages'));
  ipcMain.handle(channels.managedPackage,async(event,action:unknown)=>{
    const parent=trustedWindow(event);
    if(action==='file'){
      const chosen=await dialog.showOpenDialog(parent,{title:'Instalar pacote do catálogo autorizado',properties:['openFile'],filters:[{name:'Pacote ZIP',extensions:['zip']}]});
      if(chosen.canceled||chosen.filePaths.length!==1)return packages.status();
      return packages.change('install',chosen.filePaths[0]);
    }
    return action===undefined?packages.status():packages.change(action);
  });
  let packageCheckBusy=false;
  let packageDownload: AbortController | null = null;
  ipcMain.handle(channels.verifyEnginePackage, async (event, expected:unknown) => {
    const parent=trustedWindow(event);
    const digest=parseExpectedHash(expected);
    if(packageCheckBusy||packageDownload)throw Error('Uma operação de pacote está em andamento.');
    packageCheckBusy=true;
    try{
      const selection=await dialog.showOpenDialog(parent,{title:'Escolher pacote para verificar',properties:['openFile']});
      if(selection.canceled||selection.filePaths.length!==1)return null;
      return await verifyEnginePackage(selection.filePaths[0],digest);
    }finally{packageCheckBusy=false;}
  });
  ipcMain.handle(channels.cancelEngineDownload, event => {
    trustedWindow(event);
    packageDownload?.abort();
  });
  ipcMain.handle(channels.downloadEnginePackage, async (event, raw:unknown, expected:unknown) => {
    const parent=trustedWindow(event);
    const source=validateSource(raw,parseExpectedHash(expected));
    if(packageCheckBusy||packageDownload)throw Error('Uma operação de pacote está em andamento.');
    const controller=new AbortController();packageDownload=controller;
    try {
      const confirm=await dialog.showMessageBox(parent,{type:'warning',title:'Confirmar download de pacote',
        message:'Baixar um arquivo da fonte escolhida?',detail:source.url.href+'\nO SHA-256 deve vir de fonte confiável independente. O arquivo não será instalado nem executado. A conexão usa a rede da central, não o proxy de um perfil.',
        buttons:['Cancelar','Baixar e conferir'],defaultId:0,cancelId:0,noLink:true});
      if(confirm.response!==1||controller.signal.aborted)return null;
      const destination=await dialog.showSaveDialog(parent,{title:'Salvar pacote verificado',defaultPath:join(app.getPath('downloads'),'motor-verificado.zip'),filters:[{name:'Pacote ZIP',extensions:['zip']}]});
      if(destination.canceled||!destination.filePath||controller.signal.aborted)return null;
      if(!/\.zip$/i.test(destination.filePath)||existsSync(destination.filePath))throw Error('Escolha um arquivo ZIP novo.');
      let lastUpdate=0;
      const result=await preparePackage(source.url.href,source.expected,destination.filePath,{signal:controller.signal,onProgress(bytes,total){
        const now=Date.now();
        if(now-lastUpdate<200 && bytes!==total)return;
        lastUpdate=now;
        if(!parent.isDestroyed())parent.webContents.send(channels.engineDownloadProgress,bytes,total);
      }});
      return {bytes:result.bytes,actual:result.sha256,matches:true};
    } catch {
      if(controller.signal.aborted)return null;
      throw Error('Download não concluído. Confira a fonte HTTPS, SHA-256, rede, espaço e escolha um arquivo novo.');
    } finally {packageDownload=null;}
  });
  ipcMain.handle(channels.open, (event, value: unknown) => openTemporary(value, trustedWindow(event)));
  let extensionReviewBusy=false,backupCheckBusy=false;
  ipcMain.handle(channels.reviewExtension,async event=>{
    const parent=trustedWindow(event);
    if(extensionReviewBusy)throw Error('Já existe uma análise em andamento.');
    extensionReviewBusy=true;
    try{
      const selection=await dialog.showOpenDialog(parent,{title:'Escolher manifest.json de uma extensão local',properties:['openFile'],filters:[{name:'Manifesto JSON',extensions:['json']}]});
      if(selection.canceled||selection.filePaths.length!==1)return null;
      return await readExtensionManifest(selection.filePaths[0]);
    }catch{throw Error('Não foi possível ler o manifesto da extensão.');}finally{extensionReviewBusy=false;}
  });
  ipcMain.handle(channels.verifyBackup,async event=>{
    const parent=trustedWindow(event);
    if(process.platform!=='win32')throw Error('A verificação exige Windows.');
    if(backupCheckBusy)throw Error('Já existe uma verificação em andamento.');
    backupCheckBusy=true;
    try{
      const selection=await dialog.showOpenDialog(parent,{title:'Verificar cópia cifrada',properties:['openFile'],filters:[{name:'Backup do Meu Navegador',extensions:['mnb']}]});
      if(selection.canceled||selection.filePaths.length!==1)return null;
      const file=selection.filePaths[0];if(!/\.mnb$/i.test(file))throw Error('Formato incorreto.');
      const script=join(app.getAppPath(),'scripts','recuperar-perfis.ps1');
      const output=await new Promise<string>((resolve,reject)=>{
        execFile('powershell.exe',['-NoProfile','-NonInteractive','-File',script,'-Acao','Verificar','-Catalogo',app.getPath('userData'),'-Arquivo',file,'-ResultadoVerificacao'],{windowsHide:true,timeout:600000,maxBuffer:65536},(err,stdout)=>err?reject(Error('Verificação falhou.')):resolve(stdout));
      });
      return parseBackupVerification(output,new Date().toISOString());
    }catch{throw Error('A cópia não foi confirmada. Confira o arquivo, a conta do Windows e as permissões da ferramenta.');}finally{backupCheckBusy=false;}
  });
  ipcMain.handle(channels.recovery, async event => {
    trustedWindow(event);
    await new Promise<void>((resolve,reject) => {
      execFile('wscript.exe', [join(app.getAppPath(),'scripts','backup-e-recuperacao.vbs'),app.getPath('userData')],
        {windowsHide:true,timeout:10000}, error => error
          ? reject(new Error('O Windows não conseguiu abrir a ferramenta de backup.')) : resolve());
    });
  });

  shell = new BrowserWindow({ icon:windowIcon,
    width: 1440, height: 880, minWidth: 600, minHeight: 500, title: 'Meu Navegador Studio',
    ...(process.platform==='win32' ? {titleBarStyle:'hidden' as const,
      titleBarOverlay:{color:'#10101f',symbolColor:'#eeeaf5',height:33}} : {}),
    backgroundColor: '#0e0e1d', show: false,
    webPreferences: { preload: join(__dirname, 'preload.cjs'), nodeIntegration: false,
      contextIsolation: true, sandbox: true, webSecurity: true, navigateOnDragDrop: false }
  });
  shell.removeMenu();
  shell.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  shell.webContents.on('will-frame-navigate', event => event.preventDefault());
  shell.webContents.on('render-process-gone', (_event, details) => {
    log('shell-renderer-gone', details.reason);
    app.exit(1);
  });
  shell.on('close',event=>{
    if(!quitRequested&&!flushing&&!flushed&&advanced?.keepRunningWhenHidden){
      event.preventDefault();
      try{
        if(!tray){
          const restore=()=>{if(shell?.isMinimized())shell.restore();shell?.show();shell?.focus();};
          tray=new Tray(windowIcon);
          tray.setToolTip('Meu Navegador Studio · em segundo plano');
          tray.setContextMenu(Menu.buildFromTemplate([
            {label:'Abrir Meu Navegador Studio',click:restore},
            {type:'separator'},
            {label:'Sair e fechar os perfis dos dois modos',click:()=>{quitRequested=true;app.quit();}}
          ]));
          tray.on('double-click',restore);tray.on('click',restore);
        }
        shell?.hide();
      }catch{dialog.showErrorBox('Segundo plano indisponível','Não foi possível criar o ícone na bandeja. A central e as rotinas continuam abertas.');}
      return;
    }
    panelClosing=true;
    if(!flushed){event.preventDefault();app.quit();}
  });
  shell.webContents.on('did-start-navigation',()=>{profiles.paste.clear();advancedProfiles?.paste.clear();});
  shell.webContents.on('destroyed',()=>{profiles.paste.clear();advancedProfiles?.paste.clear();});
  shell.on('closed', () => { shell = null; app.quit(); });
  await shell.loadURL(home);
  shell.show();
  log('shell-ready');
}

function catalogueAvailable() {
  const catalog = app.getPath('userData');
  try {
    mkdirSync(dirname(catalog), {recursive:true});
    // Keep the descriptor open until process exit. Offline recovery requests exclusive Windows sharing.
    openSync(catalog + '.manutencao.lock', 'a+');
    if (existsSync(catalog + '.restauracao-pendente')) throw new Error();
    return true;
  } catch {
    dialog.showErrorBox('Catálogo em manutenção', 'Conclua o backup ou a recuperação antes de abrir a central. Se houve interrupção, abra a ferramenta de recuperação pelo guia da versão pessoal.');
    return false;
  }
}

if (app.isPackaged && app.commandLine.hasSwitch('studio-install-engines')) {
  app.whenReady().then(() => provisionEngines(app.getPath('userData'),process.resourcesPath))
    .then(() => app.exit(0), () => app.exit(1));
} else if (catalogueAvailable() && app.requestSingleInstanceLock()) {
  app.on('will-quit', () => log('app-quit'));
  app.on('second-instance', () => {
    if (shell?.isMinimized()) shell.restore();
    shell?.show();
    shell?.focus();
  });
  app.whenReady().then(start).catch(() => { log('startup-failed'); app.exit(1); });
} else {
  app.quit();
}
