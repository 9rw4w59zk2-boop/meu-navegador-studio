import {app,ipcMain,dialog,type BrowserWindow,type IpcMainInvokeEvent} from 'electron';
import {existsSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {autoUpdater} from 'electron-updater';
import {installationBlock,downloadMetrics} from './update-policy.mjs';
import type {StudioUpdate} from '../../shared/studio';

export interface StudioUpdaterService {
  status():StudioUpdate;
  check():Promise<StudioUpdate>;
  download():Promise<StudioUpdate>;
  install(parent:BrowserWindow):Promise<StudioUpdate>;
  onChange(listener:(state:StudioUpdate)=>void):()=>void;
}

/** One updater for the application. Both workspaces share this service and its flush gate. */
export function registerUpdater(trusted:(event:IpcMainInvokeEvent)=>BrowserWindow,flush:()=>Promise<boolean>,cancelFlush:()=>void=()=>{}):StudioUpdaterService{
  const configured=app.isPackaged&&existsSync(join(process.resourcesPath,'app-update.yml'));
  const block=()=>installationBlock({packaged:app.isPackaged,platform:process.platform,configured,runtimeEntries:existsSync(join(app.getAppPath(),'runtime'))?readdirSync(join(app.getAppPath(),'runtime')).length:0});
  let state:StudioUpdate={current:app.getVersion(),status:configured?'idle':'unavailable',message:configured?undefined:'Instale o Studio pelo instalador para ativar as atualizações.'};
  let operating=false;
  const listeners=new Set<(state:StudioUpdate)=>void>();
  const status=()=>({...state});
  const set=(p:Partial<StudioUpdate>)=>{state={...state,...p};for(const listener of listeners){try{listener(status());}catch{/* An observer cannot interrupt the updater. */}}};
  const fail=()=>{const wasInstalling=state.status==='installing';set({status:'error',message:wasInstalling?'Não foi possível iniciar o instalador. A central voltou a ficar disponível. Sessões já encerradas e a limpeza ao sair que tiver sido concluída permanecem assim.':'Não foi possível concluir a atualização. Confira a conexão e tente novamente.'});if(wasInstalling)cancelFlush();};
  autoUpdater.autoDownload=false;
  autoUpdater.autoInstallOnAppQuit=false;
  autoUpdater.allowDowngrade=false;
  autoUpdater.allowPrerelease=false;
  autoUpdater.on('checking-for-update',()=>set({status:'checking',message:undefined}));
  autoUpdater.on('update-available',info=>set({status:'available',next:info.version,message:undefined}));
  autoUpdater.on('update-not-available',()=>set({status:'current',next:undefined,message:undefined}));
  autoUpdater.on('download-progress',p=>set({status:'downloading',...downloadMetrics(p)}));
  autoUpdater.on('update-downloaded',info=>set({status:'ready',next:info.version,percent:100,message:undefined}));
  autoUpdater.on('error',fail);
  async function check(){
    if(!configured||operating||['downloading','ready','installing'].includes(state.status))return status();
    operating=true;try{await autoUpdater.checkForUpdates();}catch{fail();}finally{operating=false;}
    return status();
  }
  async function download(){
    if(!configured||operating||state.status!=='available')return status();
    operating=true;set({status:'downloading',percent:0,bytes:0,total:0,speed:0});
    try{await autoUpdater.downloadUpdate();}catch{fail();}finally{operating=false;}
    return status();
  }
  async function install(parent:BrowserWindow){
    if(operating||state.status!=='ready')return status();
    if(parent.isDestroyed())throw Error('Abra a central para confirmar a atualização.');
    operating=true;
    try{
      const reason=block();if(reason){set({message:reason});return status();}
      if(parent.isMinimized())parent.restore();
      parent.show();
      const choice=await dialog.showMessageBox(parent,{type:'question',title:'Atualizar Meu Navegador Studio',message:'Fechar as sessões dos dois modos e instalar a atualização?',detail:'O Studio será reiniciado neste computador e as filas serão encerradas. As configurações e os catálogos serão preservados, exceto os perfis selecionados pela limpeza automática ao sair do Avançado, se você a ativou.',buttons:['Cancelar','Instalar e reabrir'],defaultId:0,cancelId:0});
      if(choice.response!==1)return status();
      const finalBlock=block();if(finalBlock){set({message:finalBlock});return status();}
      if(!await flush()){set({message:'Há uma sessão ou tarefa que não encerrou. A atualização não foi iniciada.'});return status();}
      set({status:'installing',message:undefined});
      setImmediate(()=>{try{autoUpdater.quitAndInstall(true,true);}catch{fail();}});
    }catch{fail();}finally{operating=false;}
    return status();
  }
  const service:StudioUpdaterService={status,check,download,install,onChange(listener){listeners.add(listener);return()=>listeners.delete(listener);}};
  ipcMain.handle('studio:updateStatus',e=>{trusted(e);return status();});
  ipcMain.handle('studio:updateCheck',e=>{trusted(e);return check();});
  ipcMain.handle('studio:updateDownload',e=>{trusted(e);return download();});
  ipcMain.handle('studio:updateInstall',e=>install(trusted(e)));
  if(configured){
    const first=setTimeout(()=>void check(),8000);
    const interval=setInterval(()=>void check(),6*60*60*1000);
    app.once('will-quit',()=>{clearTimeout(first);clearInterval(interval);listeners.clear();});
  }
  return service;
}
