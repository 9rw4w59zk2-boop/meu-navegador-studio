import { contextBridge, ipcRenderer } from 'electron';
import { channels, type Desktop } from '../shared/bridge';

const desktop: Desktop = {
  studio: {qaDisplays:()=>ipcRenderer.invoke('studio:qaDisplays'),qaList:()=>ipcRenderer.invoke('studio:qaList'),qaOpen:(count,display,seconds)=>ipcRenderer.invoke('studio:qaOpen',count,display,seconds),qaClose:()=>ipcRenderer.invoke('studio:qaClose'),qaFocus:id=>ipcRenderer.invoke('studio:qaFocus',id),qaCapture:id=>ipcRenderer.invoke('studio:qaCapture',id),generatePrompt:(port,description,kind,model)=>ipcRenderer.invoke('studio:generatePrompt',port,description,kind,model),configureComfy:(origin,token)=>ipcRenderer.invoke('studio:configureComfy',origin,token),obsCommand:(password,action,target)=>ipcRenderer.invoke('studio:obsCommand',password,action,target),vpsStatus:(origin,name,password)=>ipcRenderer.invoke('studio:vpsStatus',origin,name,password),composePrompt:(kind,description,style,details)=>ipcRenderer.invoke('studio:composePrompt',kind,description,style,details),remoteDesktop:host=>ipcRenderer.invoke('studio:remoteDesktop',host),updateStatus:()=>ipcRenderer.invoke('studio:updateStatus'),updateCheck:()=>ipcRenderer.invoke('studio:updateCheck'),updateDownload:()=>ipcRenderer.invoke('studio:updateDownload'),updateInstall:()=>ipcRenderer.invoke('studio:updateInstall'),obsStatus:password=>ipcRenderer.invoke('studio:obsStatus',password),gallery:()=>ipcRenderer.invoke('studio:gallery'),openGallery:()=>ipcRenderer.invoke('studio:openGallery'),saveToGallery:(port,id,index)=>ipcRenderer.invoke('studio:saveToGallery',port,id,index),hardware:()=>ipcRenderer.invoke('studio:hardware'),comfyStatus:port=>ipcRenderer.invoke('studio:comfyStatus',port),importWorkflow:()=>ipcRenderer.invoke('studio:importWorkflow'),submitWorkflow:(port,json)=>ipcRenderer.invoke('studio:submitWorkflow',port,json),jobStatus:(port,id)=>ipcRenderer.invoke('studio:jobStatus',port,id),saveOutput:(port,id,index)=>ipcRenderer.invoke('studio:saveOutput',port,id,index)},
  profiles: {
    onProxyPaste:callback=>{
      let active=true, sequence=0;
      const receive=(event:ClipboardEvent)=>{
        if(!(event.target instanceof HTMLInputElement) || !event.target.matches('input[data-proxy-paste]'))return;
        event.preventDefault();
        const revision=++sequence;
        callback('pending');
        ipcRenderer.invoke('profiles:stageProxyPaste',event.clipboardData?.getData('text/plain')).then(result=>{
          if(active && sequence===revision)callback(result);
          else for(const item of result)if(item.ticket)void ipcRenderer.invoke('profiles:discardProxyPaste',item.ticket);
        }).catch(()=>{if(active && sequence===revision)callback('invalid');});
      };
      document.addEventListener('paste',receive,true);
      return ()=>{active=false;document.removeEventListener('paste',receive,true);};
    },
    discardProxyPaste:ticket=>ipcRenderer.invoke('profiles:discardProxyPaste',ticket),
    getMedia:id=>ipcRenderer.invoke('profiles:getMedia',id),
    setMedia:(id,policy)=>ipcRenderer.invoke('profiles:setMedia',id,policy),
    resetMedia:id=>ipcRenderer.invoke('profiles:resetMedia',id),
    getIdentity: id => ipcRenderer.invoke('profiles:getIdentity', id),
    setIdentity: (id, settings) => ipcRenderer.invoke('profiles:setIdentity', id, settings),
    inspect: id => ipcRenderer.invoke('profiles:inspect', id),
    setProxy: (id, endpoint, choice) => ipcRenderer.invoke('profiles:setProxy', id, endpoint, choice),
    setSharedLock:(id,enabled)=>ipcRenderer.invoke('profiles:setSharedLock',id,enabled),
    rotationOrigin:id=>ipcRenderer.invoke('profiles:rotationOrigin',id),
    setRotationOrigin:(id,origin)=>ipcRenderer.invoke('profiles:setRotationOrigin',id,origin),
    rotationAuthorization:(id,action)=>ipcRenderer.invoke('profiles:rotationAuthorization',id,action),
    renewProxy:id=>ipcRenderer.invoke('profiles:renewProxy',id),
    standby:id=>ipcRenderer.invoke('profiles:standby',id),
    extensions:(id,change)=>ipcRenderer.invoke('profiles:extensions',id,change),
    editableCookies:(id,scope)=>ipcRenderer.invoke('profiles:editableCookies',id,scope),
    removeCookie:(id,token,scope)=>ipcRenderer.invoke('profiles:removeCookie',id,token,scope),
    changeCookie:(id,token,value,scope)=>ipcRenderer.invoke('profiles:changeCookie',id,token,value,scope),
    cookieArchive:(id,action,scope,format)=>ipcRenderer.invoke('profiles:cookieArchive',id,action,scope,format),
    setIpObserver:(id,url)=>ipcRenderer.invoke('profiles:setIpObserver',id,url),
    setStartupRoute:(id,mode)=>ipcRenderer.invoke('profiles:setStartupRoute',id,mode),
    updateStandby:(id,action)=>ipcRenderer.invoke('profiles:updateStandby',id,action),
    extensionLibrary:id=>ipcRenderer.invoke('profiles:extensionLibrary',id),
    extensionDetails:(profile,id)=>ipcRenderer.invoke('profiles:extensionDetails',profile,id),
    visitExtension:(profile,id)=>ipcRenderer.invoke('profiles:visitExtension',profile,id),
    forgetExtension:id=>ipcRenderer.invoke('profiles:forgetExtension',id),
    registerExtension:(id,name)=>ipcRenderer.invoke('profiles:registerExtension',id,name),
    assignExtensions:(id,ids)=>ipcRenderer.invoke('profiles:assignExtensions',id,ids),
    reconnectStandby:id=>ipcRenderer.invoke('profiles:reconnectStandby',id),
    importEndpoints:items=>ipcRenderer.invoke('profiles:importEndpoints',items),
    proxyLibrary:()=>ipcRenderer.invoke('profiles:proxyLibrary'),
    changeProxyLibrary:(endpoint,action)=>ipcRenderer.invoke('profiles:changeProxyLibrary',endpoint,action),
    nativeSettings:(id,section)=>ipcRenderer.invoke('profiles:nativeSettings',id,section),
    testDraftProxy:(id,engine,proxy)=>ipcRenderer.invoke('profiles:testDraftProxy',id,engine,proxy),
    testProxy: (id,route) => ipcRenderer.invoke('profiles:testProxy', id,route),
    list: () => ipcRenderer.invoke('profiles:list'),
    create: (settings,options) => ipcRenderer.invoke('profiles:create', settings,options),
    edit: (id, settings) => ipcRenderer.invoke('profiles:edit', id, settings),
    duplicate: id => ipcRenderer.invoke('profiles:duplicate', id),
    remove: id => ipcRenderer.invoke('profiles:remove', id),
    openNormal:id=>ipcRenderer.invoke('profiles:openNormal',id),
    normalInspector:id=>ipcRenderer.invoke('profiles:normalInspector',id),
    openLaboratory:id=>ipcRenderer.invoke('profiles:openLaboratory',id),
    open:id=>ipcRenderer.invoke('profiles:openLaboratory',id),
    close: id => ipcRenderer.invoke('profiles:close', id),
    onChange: callback => {
      const notify = () => callback();
      ipcRenderer.on('profiles:changed', notify);
      return () => { ipcRenderer.removeListener('profiles:changed', notify); };
    }
  },
  runtime: () => ipcRenderer.invoke(channels.runtime),
  compatibilityEngine:(action,input,releaseId)=>ipcRenderer.invoke(channels.compatibilityEngine,action,input,releaseId),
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
