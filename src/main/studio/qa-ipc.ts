import {app,BrowserWindow,ipcMain,screen,type IpcMainInvokeEvent} from 'electron';
import {demoBounds,demoDuration} from './local-qa.mjs';
import {randomUUID} from 'node:crypto';
const html=`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><title>Teste local Studio</title><style>body{background:#151123;color:#eee;font:16px system-ui;padding:24px}button,input{font:inherit;padding:8px}h1{color:#c49aff}</style><h1>Janela de demonstração</h1><p>Ambiente local, sem rede, sem perfis e sem contas reais.</p><button id="b">Testar clique</button><p id="c">Cliques: 0</p><label>Testar teclado <input maxlength="100" placeholder="Texto de exemplo"></label><script>let n=0;document.getElementById('b').addEventListener('click',()=>{document.getElementById('c').textContent='Cliques: '+(++n)})</script></html>`;
const page='data:text/html;charset=utf-8,'+encodeURIComponent(html);
export function registerQa(trusted:(e:IpcMainInvokeEvent)=>BrowserWindow){
  const windows=new Map<string,{win:BrowserWindow;timer?:ReturnType<typeof setTimeout>;expires?:number;label:string}>();
  const dispose=()=>{for(const {win} of windows.values())if(!win.isDestroyed())win.destroy();};
  const items=()=>[...windows].map(([id,w])=>({id,label:w.label,expires:w.expires}));
  app.once('before-quit',dispose);
  ipcMain.handle('studio:qaDisplays',e=>{trusted(e);return screen.getAllDisplays().map(d=>({id:d.id,label:d.label||'Monitor '+d.id,width:d.workArea.width,height:d.workArea.height}));});
  ipcMain.handle('studio:qaList',e=>{trusted(e);return items();});
  ipcMain.handle('studio:qaOpen',async(e,count:unknown,display:unknown,seconds:unknown)=>{trusted(e);if(typeof count!=='number'||!Number.isInteger(count)||count<1||count>6||windows.size)throw Error('Feche as janelas de teste anteriores e escolha de 1 a 6.');const area=screen.getAllDisplays().find(d=>d.id===display)?.workArea;if(!area)throw Error('Monitor indisponível.');const duration=demoDuration(seconds);const bounds=Array.from({length:count},(_,i)=>demoBounds(area,count,i));try{for(let i=0;i<count;i++){const id=randomUUID();const win=new BrowserWindow({...bounds[i],title:'Studio — Teste local '+(i+1),autoHideMenuBar:true,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,partition:'qa-'+id}});const record:{win:BrowserWindow;timer?:ReturnType<typeof setTimeout>;expires?:number;label:string}={win,label:'Teste '+(i+1)};windows.set(id,record);win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',event=>event.preventDefault());win.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*','file://*/*']},(_details,callback)=>callback({cancel:true}));win.webContents.session.setPermissionRequestHandler((_wc,_p,cb)=>cb(false));win.on('closed',()=>{clearTimeout(record.timer);windows.delete(id);});await win.loadURL(page);if(duration){record.expires=Date.now()+duration*1000;record.timer=setTimeout(()=>{if(!win.isDestroyed())win.destroy();},duration*1000);}}return items();}catch(e){dispose();throw e;}});
  ipcMain.handle('studio:qaClose',e=>{trusted(e);dispose();return items();});
  ipcMain.handle('studio:qaFocus',(e,id:unknown)=>{trusted(e);const w=typeof id==='string'?windows.get(id):undefined;if(!w||w.win.isDestroyed())throw Error('Janela encerrada.');w.win.show();w.win.focus();});
  ipcMain.handle('studio:qaCapture',async(e,id:unknown)=>{trusted(e);const w=typeof id==='string'?windows.get(id):undefined;if(!w||w.win.isDestroyed())throw Error('Janela encerrada.');for (let attempt = 0; ; attempt++) {
      if (w.win.isDestroyed()) throw Error('Janela encerrada.');
      try {
        const picture = await w.win.webContents.capturePage();
        return picture.resize({width:640}).toDataURL();
      } catch (error) {
        // O compositor do Windows pode ainda não ter entregue o primeiro quadro.
        if (attempt >= 3 || !(error instanceof Error) || !error.message.includes('UnknownVizError')) throw error;
        await new Promise(resolve => setTimeout(resolve, 100 * (attempt + 1)));
      }
    }});
}
