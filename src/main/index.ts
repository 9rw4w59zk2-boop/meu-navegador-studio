import {registerQa} from './studio/qa-ipc';
import {registerUpdater} from './studio/updater';
import {registerStudio} from './studio/ipc';
import {registerWindowsBrand,windowIcon} from './windows-brand';
import {availableParallelism,totalmem} from 'node:os';
import {cpuLimits,memoryLimits} from '../shared/identity';
import {endpointOf} from './proxy-manager';
import { app, BrowserWindow, dialog, ipcMain, protocol, type IpcMainInvokeEvent } from 'electron';
import { openSync, existsSync, mkdirSync } from 'node:fs';
import {writeFile} from 'node:fs/promises';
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
import type {ProxyAuth} from '../shared/proxy';
import type {Settings,CreationOptions} from '../shared/profiles';

if (app.isPackaged || !app.commandLine.hasSwitch('user-data-dir')) {
  const lab = join(process.env.LOCALAPPDATA ?? app.getPath('appData'), 'Meu Navegador Studio');
  mkdirSync(lab,{recursive:true});
  app.setPath('userData',lab);
  app.setPath('sessionData',lab);
}

registerWindowsBrand();
app.enableSandbox();
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true } }]);
let shell: BrowserWindow | null = null;

function trustedWindow(event: IpcMainInvokeEvent): BrowserWindow {
  const frame = event.senderFrame;
  if (!shell || shell.isDestroyed() || event.sender !== shell.webContents ||
      !frame || frame !== event.sender.mainFrame || frame.url !== home) throw new Error('Origem IPC inválida.');
  return shell;
}

async function start() {
  registerLocalUI();
  registerStudio(trustedWindow);
  registerQa(trustedWindow);
  const externalVersion = installedPrivacyVersion();
  let panelClosing = false;
  const changed = () => {
    if (!panelClosing && shell && !shell.isDestroyed() && !shell.webContents.isDestroyed())
      shell.webContents.send('profiles:changed');
  };
  const store = new ProfileStore(join(app.getPath('userData'), 'perfis.sqlite'));
  const profiles = new ProfileManager(store, changed);
  const compatibilityEngines=new Map(compatibilityCatalog.map(release=>[release.id,new CompatibilityEngine(app.getPath('userData'),store,release)]));
  ipcMain.handle(channels.compatibilityEngine,async(event,action:unknown,input:unknown,key:unknown=defaultCompatibilityId)=>{
    const parent=trustedWindow(event);
    const compatibility=typeof key==='string'&&compatibilityEngines.get(key);
    if(!compatibility)throw Error('Versão desconhecida no catálogo de compatibilidade.');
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
  await profiles.recoverDeletions();
  const operations = {
    stageProxyPaste:(_parent:BrowserWindow,line:unknown)=>profiles.paste.stage(line),
    discardProxyPaste:(_parent:BrowserWindow,ticket:unknown)=>profiles.paste.discard(ticket),
    getMedia:(_parent:BrowserWindow,id:unknown)=>store.media(id),
    setMedia:(_parent:BrowserWindow,id:unknown,policy:unknown)=>profiles.setMedia(id,policy),
    resetMedia:(parent:BrowserWindow,id:unknown)=>profiles.resetMedia(id,parent),
    getIdentity: (_parent: BrowserWindow, id: unknown) => store.identity(id).requested,
    setIdentity: (_parent: BrowserWindow, id: unknown, settings: unknown) => profiles.setIdentity(id, settings),
    inspect: (parent: BrowserWindow, id: unknown) => profiles.inspect(id, parent),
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
      if (selection?.requiredChromium !== undefined) {
        const installed = selection.engine === 'privacy160' ? await externalVersion : process.versions.chrome;
        if (!installed || selection.requiredChromium !== installed) throw Error('A versão escolhida não está instalada para este motor.');
      }
      return options===undefined ? store.create(settings) : profiles.createConfigured(settings as Settings,options as CreationOptions,parent);
    },
    edit: (_parent: BrowserWindow, id: unknown, settings: unknown) => profiles.edit(id, settings),
    duplicate: (_parent: BrowserWindow, id: unknown) => profiles.duplicate(id),
    remove: (parent: BrowserWindow, id: unknown) => profiles.remove(id, parent),
    openNormal: (parent:BrowserWindow,id:unknown)=>profiles.open(id,parent,'normal'),
    normalInspector: (_parent:BrowserWindow,id:unknown)=>profiles.normalInspector(id),
    openLaboratory: (parent: BrowserWindow, id: unknown) => profiles.open(id, parent,'laboratory'),
    close: (_parent: BrowserWindow, id: unknown) => profiles.close(id)
  };
  for (const [name, action] of Object.entries(operations)) {
    ipcMain.handle('profiles:' + name, async (event, first: unknown, second: unknown, third: unknown, fourth: unknown) => {
      const parent = trustedWindow(event);
      const result = await action(parent, first, second, third, fourth);
      if (name !== 'extensionLibrary' && name !== 'stageProxyPaste' && name !== 'discardProxyPaste' && name !== 'rotationOrigin' && name !== 'rotationAuthorization' && name !== 'standby' && name !== 'proxyLibrary' && name !== 'list' && name !== 'getIdentity' && name !== 'getMedia') changed();
      return result;
    });
  }
  let flushing = false;
  let flushed = false;
  app.on('before-quit', event => {
    if (flushed) return;
    event.preventDefault();
    if (flushing) return;
    flushing = true;
    Promise.allSettled([profiles.flush(),...[...compatibilityEngines.values()].map(engine=>engine.close())]).then(results=>{
      if(results.every(result=>result.status==='fulfilled')){flushed=true;app.quit();return;}
      profiles.resumeAfterCancelledQuit();
      for(const engine of compatibilityEngines.values())engine.resumeAfterCancelledQuit();
      flushing=false;panelClosing=false;log('profile-flush-failed');
      changed();
      dialog.showErrorBox('Perfil em uso','Conclua o encerramento da janela do perfil e tente fechar a central novamente.');
    });
  });
  registerUpdater(trustedWindow,async()=>{
    if(flushing)return false;
    flushing=true;panelClosing=true;
    const results=await Promise.allSettled([profiles.flush(),...[...compatibilityEngines.values()].map(engine=>engine.close())]);
    if(results.every(result=>result.status==='fulfilled')){flushed=true;return true;}
    profiles.resumeAfterCancelledQuit();
    for(const engine of compatibilityEngines.values())engine.resumeAfterCancelledQuit();
    flushing=false;panelClosing=false;changed();return false;
  });
  app.on('will-quit', () => store.close());
  ipcMain.handle(channels.runtime, async (event): Promise<Runtime> => {
    trustedWindow(event);
    return { generatorLimits:{cpu:cpuLimits.filter(n=>n<=availableParallelism()),memory:memoryLimits.filter(n=>n<=totalmem()/2**30)},
      app: app.getVersion(), electron: process.versions.electron,
      privacy160: await externalVersion, chromium: process.versions.chrome, node: process.versions.node };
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
    panelClosing=true;
    if(!flushed){event.preventDefault();app.quit();}
  });
  shell.webContents.on('did-start-navigation',()=>profiles.paste.clear());
  shell.webContents.on('destroyed',()=>profiles.paste.clear());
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

if (catalogueAvailable() && app.requestSingleInstanceLock()) {
  app.on('will-quit', () => log('app-quit'));
  app.on('second-instance', () => {
    if (shell?.isMinimized()) shell.restore();
    shell?.focus();
  });
  app.whenReady().then(start).catch(() => { log('startup-failed'); app.exit(1); });
} else {
  app.quit();
}
