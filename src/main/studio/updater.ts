import {app,ipcMain,dialog,type BrowserWindow,type IpcMainInvokeEvent} from 'electron';
import {existsSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {autoUpdater} from 'electron-updater';
import {installationBlock,downloadMetrics} from './update-policy.mjs';
import type {StudioUpdate} from '../../shared/studio';
export function registerUpdater(trusted:(event:IpcMainInvokeEvent)=>BrowserWindow,flush:()=>Promise<boolean>){
  const configured=app.isPackaged&&existsSync(join(process.resourcesPath,'app-update.yml'));
  const block=()=>installationBlock({packaged:app.isPackaged,platform:process.platform,configured,runtimeEntries:existsSync(join(app.getAppPath(),'runtime'))?readdirSync(join(app.getAppPath(),'runtime')).length:0});
  let state:StudioUpdate={current:app.getVersion(),status:configured?'idle':'unavailable',message:configured?undefined:'Instale o Studio pelo instalador NSIS para ativar as atualizações.'};
  let operating=false;
  const set=(p:Partial<StudioUpdate>)=>{state={...state,...p};};
  const fail=()=>set({status:'error',message:'Não foi possível concluir a atualização. Confira a conexão e as Releases do Studio.'});
  // O instalador fornece o canal de atualização em resources/app-update.yml.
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
  async function check(){if(!configured||operating||['downloading','ready','installing'].includes(state.status))return;operating=true;try{await autoUpdater.checkForUpdates();}catch{fail();}finally{operating=false;}}
  ipcMain.handle('studio:updateStatus',e=>{trusted(e);return {...state};});
  ipcMain.handle('studio:updateCheck',async e=>{trusted(e);await check();return {...state};});
  ipcMain.handle('studio:updateDownload',async e=>{trusted(e);if(!configured||operating||state.status!=='available')return {...state};operating=true;set({status:'downloading',percent:0,bytes:0,total:0,speed:0});try{await autoUpdater.downloadUpdate();}catch{fail();}finally{operating=false;}return {...state};});
  ipcMain.handle('studio:updateInstall',async e=>{const parent=trusted(e);if(operating||state.status!=='ready')return {...state};operating=true;try{
    const reason=block();if(reason){set({message:reason});return {...state};}
    const choice=await dialog.showMessageBox(parent,{type:'question',title:'Atualizar Meu Navegador Studio',message:'Fechar os perfis e instalar a atualização?',detail:'O Studio será reiniciado. Os dados permanecem no catálogo separado. Se o pacote não tiver assinatura digital, o Windows poderá exibir um aviso.',buttons:['Cancelar','Instalar'],defaultId:0,cancelId:0});
    if(choice.response!==1)return {...state};
    const finalBlock=block();if(finalBlock){set({message:finalBlock});return {...state};}
    if(!await flush()){set({message:'Não foi possível encerrar todos os perfis. A atualização não foi iniciada.'});return {...state};}
    set({status:'installing',message:undefined});
    // The user already confirmed the update. Assisted NSIS otherwise waits on its Finish page.
    setImmediate(()=>{try{autoUpdater.quitAndInstall(true,true);}catch{fail();}});
  }catch{fail();}finally{operating=false;}return {...state};});
  if(configured){const first=setTimeout(()=>void check(),8000);const interval=setInterval(()=>void check(),6*60*60*1000);app.once('will-quit',()=>{clearTimeout(first);clearInterval(interval);});}
}
