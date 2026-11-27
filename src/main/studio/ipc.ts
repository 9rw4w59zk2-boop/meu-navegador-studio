import {app,ipcMain,dialog,shell,type BrowserWindow,type IpcMainInvokeEvent} from 'electron';
import {readFile,stat,open,mkdir,readdir,unlink} from 'node:fs/promises';
import {join,extname} from 'node:path';
import {readObs,obsCommand} from './obs-local.mjs';
import {randomUUID} from 'node:crypto';
import {createHostTelemetry} from './host-telemetry.mjs';
import {comfyBase,validateWorkflow,getOutputs,validId,localRequest} from './comfy-local.mjs';
import {httpsOrigin,serviceToken,serviceRequest,readVps,composePrompt,remoteHost,generatePrompt} from './production.mjs';
import {execFile} from 'node:child_process';
import type {StudioJob,StudioOutput} from '../../shared/studio';

export function registerStudio(trusted:(event:IpcMainInvokeEvent)=>BrowserWindow){
  const sample=createHostTelemetry();
  const owned=new Map<string,unknown>();
  const remote=new Map<string,{origin:string;token:string}>();
  function target(value:unknown){if(typeof value==='string'){const config=remote.get(value);if(!config)throw Error('Conexão remota não cadastrada nesta sessão.');return config;}comfyBase(value);return null;}
  function request(value:unknown,path:string,init?:RequestInit){const config=target(value);return config?serviceRequest(config.origin,path,init,config.token):localRequest(value,path,init);}
  ipcMain.handle('studio:configureComfy',async(event,origin:unknown,token:unknown)=>{trusted(event);if(remote.size>=10)throw Error('Limite de conexões desta sessão.');const config={origin:httpsOrigin(origin),token:serviceToken(token)};await serviceRequest(config.origin,'/system_stats',{},config.token);const key=randomUUID();remote.set(key,config);return key;});
  ipcMain.handle('studio:vpsStatus',(event,origin:unknown,name:unknown,password:unknown)=>{trusted(event);return readVps(origin,name,password);});
  let textBusy=false;
  ipcMain.handle('studio:generatePrompt',async(event,port:unknown,description:unknown,kind:unknown,model:unknown)=>{trusted(event);target(port);if(textBusy)throw Error('Já existe um prompt em geração.');textBusy=true;try{return await generatePrompt((path,init)=>request(port,path,init),description,kind,model);}finally{textBusy=false;}});
  ipcMain.handle('studio:composePrompt',(event,kind:unknown,description:unknown,style:unknown,details:unknown)=>{trusted(event);return composePrompt(kind,description,style,details);});
  ipcMain.handle('studio:remoteDesktop',async(event,value:unknown)=>{const parent=trusted(event);if(process.platform!=='win32')throw Error('Área de Trabalho Remota exige Windows.');const host=remoteHost(value);const answer=await dialog.showMessageBox(parent,{type:'question',message:'Abrir Área de Trabalho Remota para '+host+'?',detail:'Use apenas computadores que você administra. O Windows solicitará a autenticação.',buttons:['Cancelar','Abrir'],defaultId:0,cancelId:0});if(answer.response!==1)return false;return await new Promise<boolean>((resolve,reject)=>{const child=execFile(join(process.env.SystemRoot??'C:\\Windows','System32','mstsc.exe'),['/v:'+host]);child.once('spawn',()=>resolve(true));child.once('error',()=>reject(Error('Não consegui iniciar a Área de Trabalho Remota.')));});});
  ipcMain.handle('studio:obsCommand',async(event,password:unknown,action:unknown,target:unknown)=>{const parent=trusted(event);const answer=await dialog.showMessageBox(parent,{type:'question',message:'Confirma a alteração da sua transmissão no OBS?',detail:({start:'Iniciar transmissão principal',stop:'Encerrar transmissão principal',scene:'Trocar cena',startChannel:'Iniciar canal',stopChannel:'Encerrar canal'} as Record<string,string>)[String(action)]+' '+String(target??'').slice(0,200),buttons:['Cancelar','Confirmar'],defaultId:0,cancelId:0});if(answer.response!==1)return false;await obsCommand(password,action,target);return true;});
  async function status(port:unknown,id:unknown):Promise<StudioJob>{
    target(port);
    if(!validId(id)||owned.get(id)!==port)throw Error('Trabalho não pertence a esta sessão do Studio.');
    const history=await (await request(port,'/history/'+encodeURIComponent(id))).json();
    const entry=history[id];
    if(!entry){
      const queue=await (await request(port,'/queue')).json();
      const running=Array.isArray(queue.queue_running)&&queue.queue_running.some((row:unknown)=>Array.isArray(row)&&row[1]===id);
      return {id,state:running?'running':'queued',outputs:[]};
    }
    return {id,state:entry.status?.status_str==='error'?'error':entry.status?.completed?'done':'running',outputs:getOutputs(entry)};
  }
  const galleryDir=()=>join(app.getPath('userData'),'studio-gallery');
  async function output(port:unknown,id:unknown,index:unknown){
    const job=await status(port,id);
    if(job.state!=='done'||typeof index!=='number'||!Number.isInteger(index)||!job.outputs[index])throw Error('Resultado indisponível.');
    return job.outputs[index];
  }
  async function download(port:unknown,item:StudioOutput,file:string){
    const response=await request(port,'/view?'+new URLSearchParams({...item}));
    const reader=response.body?.getReader();if(!reader)throw Error('Resposta vazia.');
    const target=await open(file,'wx').catch(async error=>{await reader.cancel().catch(()=>undefined);throw error;});
    let complete=false;let bytes=0;
    try{for(;;){const part=await reader.read();if(part.done)break;bytes+=part.value.byteLength;if(bytes>1024*1024*1024)throw Error('Arquivo maior que 1 GiB.');await target.writeFile(part.value);}if(!bytes)throw Error('Arquivo vazio.');complete=true;}
    finally{await reader.cancel().catch(()=>undefined);await target.close();if(!complete)await unlink(file).catch(()=>undefined);}
  }
  ipcMain.handle('studio:obsStatus',(event,password:unknown)=>{trusted(event);return readObs(password);});
  ipcMain.handle('studio:gallery',async event=>{trusted(event);const dir=galleryDir();await mkdir(dir,{recursive:true});const result=[];for(const entry of await readdir(dir,{withFileTypes:true})){if(!entry.isFile()||!/^studio-[a-f0-9-]+\.(png|jpe?g|webp|mp4|webm|mov|gif|wav|flac)$/i.test(entry.name))continue;const info=await stat(join(dir,entry.name));result.push({name:entry.name,size:info.size,modified:info.mtimeMs});}return result.sort((a,b)=>b.modified-a.modified).slice(0,500);});
  ipcMain.handle('studio:openGallery',async event=>{trusted(event);await mkdir(galleryDir(),{recursive:true});const error=await shell.openPath(galleryDir());if(error)throw Error('Não consegui abrir a galeria.');});
  ipcMain.handle('studio:saveToGallery',async(event,port:unknown,id:unknown,index:unknown)=>{trusted(event);const item=await output(port,id,index);await mkdir(galleryDir(),{recursive:true});const name='studio-'+randomUUID()+extname(item.filename).toLowerCase();await download(port,item,join(galleryDir(),name));return name;});
  ipcMain.handle('studio:hardware',async event=>{trusted(event);const data=await sample();const studioWorkingSetBytes=app.getAppMetrics().reduce((sum,p)=>sum+(p.memory?.workingSetSize??0)*1024,0);return {...data,studioWorkingSetBytes};});
  ipcMain.handle('studio:comfyStatus',async(event,port:unknown)=>{
    trusted(event);const data=await (await request(port,'/system_stats')).json();return {version:typeof data.system?.comfyui_version==='string'?data.system.comfyui_version:null};
  });
  ipcMain.handle('studio:importWorkflow',async event=>{
    const selected=await dialog.showOpenDialog(trusted(event),{title:'Importar workflow ComfyUI (API)',properties:['openFile'],filters:[{name:'JSON',extensions:['json']}]});
    const file=selected.filePaths[0];if(selected.canceled||!file)return null;
    if((await stat(file)).size>2*1024*1024)throw Error('Fluxo maior que 2 MB.');
    const json=await readFile(file,'utf8');validateWorkflow(json);
    return {name:file.split(/[\\/]/).at(-1)??'workflow.json',json};
  });
  ipcMain.handle('studio:submitWorkflow',async(event,port:unknown,json:unknown)=>{
    trusted(event);target(port);const prompt=validateWorkflow(json);
    if(owned.size>=100)throw Error('Limite de trabalhos desta sessão atingido.');
    const data=await (await request(port,'/prompt',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt,client_id:randomUUID()})})).json();
    if(!validId(data.prompt_id))throw Error('ComfyUI não confirmou o trabalho.');
    owned.set(data.prompt_id,port);return data.prompt_id;
  });
  ipcMain.handle('studio:jobStatus',(event,port:unknown,id:unknown)=>{trusted(event);return status(port,id);});
  ipcMain.handle('studio:saveOutput',async(event,port:unknown,id:unknown,index:unknown)=>{
    const parent=trusted(event);const item=await output(port,id,index);
    const result=await dialog.showSaveDialog(parent,{title:'Salvar mídia gerada',defaultPath:item.filename});
    if(result.canceled||!result.filePath)return false;
    await download(port,item,result.filePath);
    return true;
  });
}
