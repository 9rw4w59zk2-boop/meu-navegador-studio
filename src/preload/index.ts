import { contextBridge, ipcRenderer } from 'electron';
import { channels, type Desktop } from '../shared/bridge';

function profileAPI(prefix:'profiles'|'advanced-profiles'):Desktop['profiles'] {return {
    onProxyPaste:callback=>{
      let active=true, sequence=0;
      const receive=(event:ClipboardEvent)=>{
        if(!(event.target instanceof HTMLInputElement) || !event.target.matches('input[data-proxy-paste]'))return;
        event.preventDefault();
        const revision=++sequence;
        callback('pending');
        ipcRenderer.invoke(prefix+':stageProxyPaste',event.clipboardData?.getData('text/plain')).then(result=>{
          if(active && sequence===revision)callback(result);
          else for(const item of result)if(item.ticket)void ipcRenderer.invoke(prefix+':discardProxyPaste',item.ticket);
        }).catch(()=>{if(active && sequence===revision)callback('invalid');});
      };
      document.addEventListener('paste',receive,true);
      return ()=>{active=false;document.removeEventListener('paste',receive,true);};
    },
    discardProxyPaste:ticket=>ipcRenderer.invoke(prefix+':discardProxyPaste',ticket),
    getMedia:id=>ipcRenderer.invoke(prefix+':getMedia',id),
    setMedia:(id,policy)=>ipcRenderer.invoke(prefix+':setMedia',id,policy),
    resetMedia:id=>ipcRenderer.invoke(prefix+':resetMedia',id),
    getIdentity: id => ipcRenderer.invoke(prefix+':getIdentity', id),
    setIdentity: (id, settings) => ipcRenderer.invoke(prefix+':setIdentity', id, settings),
    replaceCatalog:(id,choice)=>ipcRenderer.invoke(prefix+':replaceCatalog',id,choice),
    assignMissingCatalog:ids=>ipcRenderer.invoke(prefix+':assignMissingCatalog',ids),
    inspect: id => ipcRenderer.invoke(prefix+':inspect', id),
    revealProxyCredentials:id=>ipcRenderer.invoke(prefix+':revealProxyCredentials',id),
    setProxy: (id, endpoint, choice) => ipcRenderer.invoke(prefix+':setProxy', id, endpoint, choice),
    setSharedLock:(id,enabled)=>ipcRenderer.invoke(prefix+':setSharedLock',id,enabled),
    rotationOrigin:id=>ipcRenderer.invoke(prefix+':rotationOrigin',id),
    setRotationOrigin:(id,origin)=>ipcRenderer.invoke(prefix+':setRotationOrigin',id,origin),
    rotationAuthorization:(id,action)=>ipcRenderer.invoke(prefix+':rotationAuthorization',id,action),
    renewProxy:id=>ipcRenderer.invoke(prefix+':renewProxy',id),
    standby:id=>ipcRenderer.invoke(prefix+':standby',id),
    extensions:(id,change)=>ipcRenderer.invoke(prefix+':extensions',id,change),
    editableCookies:(id,scope)=>ipcRenderer.invoke(prefix+':editableCookies',id,scope),
    removeCookie:(id,token,scope)=>ipcRenderer.invoke(prefix+':removeCookie',id,token,scope),
    changeCookie:(id,token,value,scope)=>ipcRenderer.invoke(prefix+':changeCookie',id,token,value,scope),
    cookieArchive:(id,action,scope,format)=>ipcRenderer.invoke(prefix+':cookieArchive',id,action,scope,format),
    setIpObserver:(id,url)=>ipcRenderer.invoke(prefix+':setIpObserver',id,url),
    setStartupRoute:(id,mode)=>ipcRenderer.invoke(prefix+':setStartupRoute',id,mode),
    updateStandby:(id,action)=>ipcRenderer.invoke(prefix+':updateStandby',id,action),
    extensionLibrary:id=>ipcRenderer.invoke(prefix+':extensionLibrary',id),
    extensionDetails:(profile,id)=>ipcRenderer.invoke(prefix+':extensionDetails',profile,id),
    visitExtension:(profile,id)=>ipcRenderer.invoke(prefix+':visitExtension',profile,id),
    forgetExtension:id=>ipcRenderer.invoke(prefix+':forgetExtension',id),
    registerExtension:(id,name)=>ipcRenderer.invoke(prefix+':registerExtension',id,name),
    assignExtensions:(id,ids)=>ipcRenderer.invoke(prefix+':assignExtensions',id,ids),
    reconnectStandby:id=>ipcRenderer.invoke(prefix+':reconnectStandby',id),
    importEndpoints:items=>ipcRenderer.invoke(prefix+':importEndpoints',items),
    proxyLibrary:()=>ipcRenderer.invoke(prefix+':proxyLibrary'),
    changeProxyLibrary:(endpoint,action)=>ipcRenderer.invoke(prefix+':changeProxyLibrary',endpoint,action),
    nativeSettings:(id,section)=>ipcRenderer.invoke(prefix+':nativeSettings',id,section),
    testDraftProxy:(id,engine,proxy)=>ipcRenderer.invoke(prefix+':testDraftProxy',id,engine,proxy),
    testProxy: (id,route) => ipcRenderer.invoke(prefix+':testProxy', id,route),
    list: () => ipcRenderer.invoke(prefix+':list'),
    create: (settings,options) => ipcRenderer.invoke(prefix+':create', settings,options),
    edit: (id, settings) => ipcRenderer.invoke(prefix+':edit', id, settings),
    duplicate: id => ipcRenderer.invoke(prefix+':duplicate', id),
    remove: id => ipcRenderer.invoke(prefix+':remove', id),
    removeConfirmed: id => ipcRenderer.invoke(prefix+':removeConfirmed', id),
    openNormal:id=>ipcRenderer.invoke(prefix+':openNormal',id),
    normalInspector:id=>ipcRenderer.invoke(prefix+':normalInspector',id),
    openLaboratory:id=>ipcRenderer.invoke(prefix+':openLaboratory',id),
    open:id=>ipcRenderer.invoke(prefix+':openLaboratory',id),
    close: id => ipcRenderer.invoke(prefix+':close', id),
    onChange: callback => {
      const notify = () => callback();
      ipcRenderer.on(prefix+':changed', notify);
      return () => { ipcRenderer.removeListener(prefix+':changed', notify); };
    }
  };}

const desktop: Desktop = {
  workspace: {
    running:()=>ipcRenderer.invoke('workspace:running'),
    current:()=>ipcRenderer.invoke('workspace:current'),
    select:mode=>ipcRenderer.invoke('workspace:select',mode),
    onChange:callback=>{
      const receive=(_event:Electron.IpcRendererEvent,mode:unknown)=>{if(mode==='normal'||mode==='advanced')callback(mode);};
      ipcRenderer.on('workspace:changed',receive);
      return ()=>ipcRenderer.removeListener('workspace:changed',receive);
    }
  },
  advanced: {
    call:(name,args)=>ipcRenderer.invoke('advanced:call',name,args),
    on:(channel,listener)=>{
      if(typeof channel!=='string'||channel.length>100)throw Error('Evento inválido.');
      const receive=(_event:Electron.IpcRendererEvent,message:{canal?:unknown;args?:unknown})=>{
        if(message?.canal===channel && Array.isArray(message.args))listener(...message.args);
      };
      ipcRenderer.on('advanced:event',receive);
      return ()=>ipcRenderer.removeListener('advanced:event',receive);
    }
  },
  studio: {qaDisplays:()=>ipcRenderer.invoke('studio:qaDisplays'),qaList:()=>ipcRenderer.invoke('studio:qaList'),qaOpen:(count,display,seconds)=>ipcRenderer.invoke('studio:qaOpen',count,display,seconds),qaClose:()=>ipcRenderer.invoke('studio:qaClose'),qaFocus:id=>ipcRenderer.invoke('studio:qaFocus',id),qaCapture:id=>ipcRenderer.invoke('studio:qaCapture',id),generatePrompt:(port,description,kind,model)=>ipcRenderer.invoke('studio:generatePrompt',port,description,kind,model),configureComfy:(origin,token)=>ipcRenderer.invoke('studio:configureComfy',origin,token),obsCommand:(password,action,target)=>ipcRenderer.invoke('studio:obsCommand',password,action,target),vpsStatus:(origin,name,password)=>ipcRenderer.invoke('studio:vpsStatus',origin,name,password),composePrompt:(kind,description,style,details)=>ipcRenderer.invoke('studio:composePrompt',kind,description,style,details),remoteDesktop:host=>ipcRenderer.invoke('studio:remoteDesktop',host),updateStatus:()=>ipcRenderer.invoke('studio:updateStatus'),updateCheck:()=>ipcRenderer.invoke('studio:updateCheck'),updateDownload:()=>ipcRenderer.invoke('studio:updateDownload'),updateInstall:()=>ipcRenderer.invoke('studio:updateInstall'),obsStatus:password=>ipcRenderer.invoke('studio:obsStatus',password),gallery:()=>ipcRenderer.invoke('studio:gallery'),openGallery:()=>ipcRenderer.invoke('studio:openGallery'),saveToGallery:(port,id,index)=>ipcRenderer.invoke('studio:saveToGallery',port,id,index),hardware:()=>ipcRenderer.invoke('studio:hardware'),comfyStatus:port=>ipcRenderer.invoke('studio:comfyStatus',port),importWorkflow:()=>ipcRenderer.invoke('studio:importWorkflow'),submitWorkflow:(port,json)=>ipcRenderer.invoke('studio:submitWorkflow',port,json),jobStatus:(port,id)=>ipcRenderer.invoke('studio:jobStatus',port,id),saveOutput:(port,id,index)=>ipcRenderer.invoke('studio:saveOutput',port,id,index)},
  checkFingerprintCatalog:(engine,workspace='normal')=>ipcRenderer.invoke('catalog:measure',engine,workspace),
  exportFingerprintReport:workspace=>ipcRenderer.invoke('catalog:export-test',workspace),
  exportIdentityComparison:()=>ipcRenderer.invoke('identity:compare-export'),
  importIncognitonCsv:()=>ipcRenderer.invoke('normal:import-incogniton-csv'),
  profiles: profileAPI('profiles'),
  privacyPresetSources: {
    list: async () => {
      const profiles = await profileAPI('profiles').list();
      return profiles.filter(profile => profile.engine === 'privacy160').map(({id,name}) => ({id,name}));
    },
    getIdentity: id => ipcRenderer.invoke('profiles:getIdentity', id),
    getMedia: id => ipcRenderer.invoke('profiles:getMedia', id)
  },
  advancedProfiles: profileAPI('advanced-profiles'),

  runtime: () => ipcRenderer.invoke(channels.runtime),
  compatibilityEngine:(action,input,releaseId)=>ipcRenderer.invoke(channels.compatibilityEngine,action,input,releaseId),
  advancedCompatibilityEngine:(action,input,releaseId)=>ipcRenderer.invoke('advanced:compatibility-engine',action,input,releaseId),
  managedPackage:action=>ipcRenderer.invoke(channels.managedPackage,action),
  engineInventory: () => ipcRenderer.invoke(channels.engineInventory),
  verifyEnginePackage: expected => ipcRenderer.invoke(channels.verifyEnginePackage, expected),
  downloadEnginePackage: (url,expected) => ipcRenderer.invoke(channels.downloadEnginePackage,url,expected),
  onEngineDownloadProgress: callback=>{
    const update=(_event:Electron.IpcRendererEvent,bytes:number,total:number|null,releaseId?:string)=>callback(bytes,total,releaseId);
    ipcRenderer.on(channels.engineDownloadProgress,update);
    return ()=>{ipcRenderer.removeListener(channels.engineDownloadProgress,update);};
  },
  cancelEngineDownload: () => ipcRenderer.invoke(channels.cancelEngineDownload),
  reviewExtension:()=>ipcRenderer.invoke(channels.reviewExtension),
  verifyBackup:()=>ipcRenderer.invoke(channels.verifyBackup),
  exportReferenceCatalog:json=>ipcRenderer.invoke(channels.exportReferenceCatalog,json),
  recovery: () => ipcRenderer.invoke(channels.recovery),
  openHttps: address => ipcRenderer.invoke(channels.open, address)
};
contextBridge.exposeInMainWorld('desktop', desktop);
