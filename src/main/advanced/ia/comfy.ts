import {randomUUID} from 'node:crypto';
import {WebSocket} from 'ws';

export const ENDERECOS_PADRAO=['http://127.0.0.1:8188','http://127.0.0.1:8000'];
export interface InfoComfy {endereco:string;versao?:string;placa?:string;vramTotalGb?:number;vramLivreGb?:number}
export interface ArquivoGerado {nome:string;subpasta:string;tipo:string;midia:'imagem'|'video'}
export interface ComfyConnection {endereco:string;token?:string}
export type ComfyTarget=string|ComfyConnection;
let tokenFor:(base:string)=>string|undefined=()=>undefined;
export function configureCredentials(resolver:(base:string)=>string|undefined){tokenFor=resolver;}
export function normalizeAddress(value:string):string {
  let u:URL;try{u=new URL(value);}catch{throw Error('Informe o endereço HTTP local ou HTTPS do ComfyUI.');}
  const local=['127.0.0.1','localhost','[::1]'].includes(u.hostname);
  if(!['https:','http:'].includes(u.protocol)||(!local&&u.protocol!=='https:')||u.username||u.password||u.search||u.hash)throw Error('Use HTTPS para ComfyUI remoto, sem senha ou parâmetros na URL. HTTP é permitido no próprio computador.');
  return u.href.replace(/\/+$/,'');
}
export function snapshotConnection(target:ComfyTarget):ComfyConnection {
  const endereco=normalizeAddress(typeof target==='string'?target:target.endereco);
  const token=typeof target==='string'?tokenFor(endereco):target.token;
  if(token!==undefined&&(typeof token!=='string'||token.length>8192||/[\r\n]/.test(token)))throw Error('Token ComfyUI inválido.');
  return Object.freeze({endereco,token:token||undefined});
}
export async function request(target:ComfyTarget,route:string,init:RequestInit={},ms=15000):Promise<Response> {
  const c=snapshotConnection(target);
  if(!route.startsWith('/')||route.startsWith('//')||/[\r\n]/.test(route))throw Error('Rota ComfyUI inválida.');
  const headers=new Headers(init.headers);if(c.token)headers.set('Authorization',`Bearer ${c.token}`);
  const signals=[AbortSignal.timeout(ms),...(init.signal?[init.signal]:[])];
  let r:Response;try{r=await fetch(c.endereco+route,{...init,headers,redirect:'error',signal:AbortSignal.any(signals)});}catch(e){
    if(init.signal?.aborted)throw Error('Cancelado.');
    throw Error('Não consegui alcançar o ComfyUI por uma conexão válida. Confira endereço, TLS e disponibilidade.');
  }
  if(!r.ok){await r.body?.cancel();throw Error(r.status===401||r.status===403?'O ComfyUI recusou a autenticação.':`ComfyUI respondeu HTTP ${r.status}.`);}
  return r;
}
export async function boundedBytes(r:Response,limit:number):Promise<Buffer>{
  const n=Number(r.headers.get('content-length')||0);if(n>limit){await r.body?.cancel();throw Error('Resposta do ComfyUI excedeu o limite.');}
  if(!r.body)return Buffer.alloc(0);
  const reader=r.body.getReader(),parts:Buffer[]=[];let length=0;
  try{for(;;){const item=await reader.read();if(item.done)break;length+=item.value.byteLength;if(length>limit)throw Error('Resposta do ComfyUI excedeu o limite.');parts.push(Buffer.from(item.value));}}catch(e){await reader.cancel().catch(()=>undefined);throw e;}finally{reader.releaseLock();}
  return Buffer.concat(parts,length);
}
export async function getJson(target:ComfyTarget,route:string,ms=15000,init:RequestInit={}):Promise<any>{
  const r=await request(target,route,init,ms);const data=await boundedBytes(r,16*1024*1024);try{return JSON.parse(data.toString('utf8'));}catch{throw Error('O ComfyUI devolveu JSON inválido.');}
}
export async function testar(target:ComfyTarget):Promise<InfoComfy>{
  const c=snapshotConnection(target),j=await getJson(c,'/system_stats',5000),d=j.devices?.[0];
  if(!j.system||!Array.isArray(j.devices))throw Error('O endereço não respondeu como ComfyUI.');
  return {endereco:c.endereco,versao:typeof j.system.comfyui_version==='string'?j.system.comfyui_version:undefined,placa:typeof d?.name==='string'?d.name.replace(/^cuda:\d+\s*/,'').replace(/\s*:\s*cudaMallocAsync$/,''):undefined,vramTotalGb:Number.isFinite(d?.vram_total)?+(d.vram_total/1024**3).toFixed(1):undefined,vramLivreGb:Number.isFinite(d?.vram_free)?+(d.vram_free/1024**3).toFixed(1):undefined};
}
export async function encontrar(preferido?:ComfyTarget):Promise<InfoComfy>{
  if(preferido)return testar(preferido);
  for(const e of ENDERECOS_PADRAO){try{return await testar(e);}catch{}}
  throw Error('Não encontrei o ComfyUI local. Abra-o ou informe o endereço em Configurações.');
}
export async function listarModelos(target:ComfyTarget):Promise<Record<string,string[]>>{
  const pastas=['checkpoints','diffusion_models','unet','loras','vae','text_encoders','clip','clip_vision','upscale_models','latent_upscale_models','facerestore_models'];
  let existentes:unknown;try{existentes=await getJson(target,'/models');}catch{}
  const out:Record<string,string[]>={};
  if(Array.isArray(existentes)){await Promise.all(pastas.filter(p=>existentes.includes(p)).map(async p=>{try{const data=await getJson(target,`/models/${p}`);out[p]=Array.isArray(data)?data.filter(v=>typeof v==='string'):[];}catch{}}));return out;}
  const info=await infoNos(target);const lista=(no:string,campo:string)=>{const d=info[no]?.input?.required?.[campo],v=Array.isArray(d?.[0])?d[0]:d?.[0]==='COMBO'?d?.[1]?.options:[];return Array.isArray(v)?v.filter(x=>typeof x==='string'):[];};
  return {checkpoints:lista('CheckpointLoaderSimple','ckpt_name'),diffusion_models:lista('UNETLoader','unet_name'),loras:lista('LoraLoader','lora_name'),vae:lista('VAELoader','vae_name')};
}
export const infoNos=(target:ComfyTarget):Promise<Record<string,any>>=>getJson(target,'/object_info',30000);
export async function subirImagem(target:ComfyTarget,nome:string,dados:Buffer):Promise<string>{
  if(dados.length>25*1024*1024||!dados.length)throw Error('Cada imagem precisa ter entre 1 byte e 25 MiB.');
  const fd=new FormData();fd.append('image',new Blob([new Uint8Array(dados)]),nome);fd.append('overwrite','false');
  const j=await getJson(target,'/upload/image',60000,{method:'POST',body:fd});
  if(typeof j.name!=='string'||j.name.length>512||/[\\]/.test(j.name)||typeof(j.subfolder??'')!=='string')throw Error('Resposta de upload inválida.');
  return j.subfolder?`${j.subfolder}/${j.name}`:j.name;
}
export async function baixarArquivo(target:ComfyTarget,a:ArquivoGerado):Promise<Buffer>{
  if(!a||typeof a.nome!=='string'||typeof a.subpasta!=='string'||!['output','temp'].includes(a.tipo))throw Error('Arquivo ComfyUI inválido.');
  const q=new URLSearchParams({filename:a.nome,subfolder:a.subpasta,type:a.tipo});
  return boundedBytes(await request(target,`/view?${q}`,{},120000),160*1024*1024);
}
/** Queue deletion is scoped by prompt ID. Old Comfy versions ignore the body of /interrupt,
 * so we never invoke that global endpoint without an explicit per-ID capability. */
export async function cancelar(target:ComfyTarget,promptId:string):Promise<void>{
  if(!/^[a-zA-Z0-9-]{1,128}$/.test(promptId))return;
  const r=await request(target,'/queue',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({delete:[promptId]})},10000);await r.body?.cancel();
}
const EXT_VIDEO=/\.(mp4|webm|mov|mkv)$/i;
export function outputFiles(history:any):ArquivoGerado[]{
  const arquivos:ArquivoGerado[]=[],seen=new Set<string>();
  for(const s of Object.values<any>(history?.outputs??{}))for(const lista of Object.values<any>(s??{}))if(Array.isArray(lista))for(const a of lista){
    if(typeof a?.filename!=='string'||a.type!=='output'||!a.filename||a.filename.length>512||typeof(a.subfolder??'')!=='string')continue;
    const key=JSON.stringify([a.filename,a.subfolder]);if(seen.has(key))continue;seen.add(key);
    arquivos.push({nome:a.filename,subpasta:a.subfolder??'',tipo:a.type,midia:EXT_VIDEO.test(a.filename)||s.animated?.[0]?'video':'imagem'});
    if(arquivos.length>100)throw Error('O fluxo produziu mais de 100 arquivos.');
  }return arquivos;
}
export async function executeHistory(target:ComfyTarget,fluxo:Record<string,any>,aoProgresso:(p:{porcentagem?:number;etapa:string})=>void,sinal?:AbortSignal,deadlineMs=2*3600_000):Promise<any>{
  const c=snapshotConnection(target),clientId=randomUUID();if(sinal?.aborted)throw Error('Cancelado.');
  // Submission is not automatically repeated: a response lost after acceptance must not duplicate a generation.
  const j=await getJson(c,'/prompt',60000,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt:fluxo,client_id:clientId}),signal:sinal});
  const id=j.prompt_id;if(typeof id!=='string'||!/^[a-zA-Z0-9-]{1,128}$/.test(id))throw Error('O ComfyUI não confirmou um identificador de trabalho válido.');
  return new Promise((resolve,reject)=>{
    let done=false,polling=false,canceling=false,failures=0;let poll:NodeJS.Timeout|undefined;
    const ws=new WebSocket(`${c.endereco.replace(/^http/,'ws')}/ws?clientId=${clientId}`,{headers:c.token?{Authorization:`Bearer ${c.token}`}:{},handshakeTimeout:8000,maxPayload:4*1024*1024,followRedirects:false});
    const deadline=setTimeout(()=>finish(Error('Tempo máximo de 2 horas atingido; confira o trabalho no ComfyUI.')),deadlineMs);
    const finish=(error?:Error,value?:any)=>{if(done)return;done=true;clearTimeout(poll);clearTimeout(deadline);sinal?.removeEventListener('abort',abort);ws.removeAllListeners();ws.on('error',()=>undefined);ws.terminate();error?reject(error):resolve(value);};
    const abort=()=>{if(canceling||done)return;canceling=true;void cancelar(c,id).then(()=>finish(Error('Cancelado. O ComfyUI aceitou a remoção deste ID da fila; uma geração já iniciada pode terminar no servidor.'))).catch(()=>finish(Error('Cancelado o acompanhamento. A remoção da fila não foi confirmada; confira o trabalho no ComfyUI.')));};
    sinal?.addEventListener('abort',abort,{once:true});if(sinal?.aborted){abort();return;}
    const inspect=async()=>{
      if(done||polling||canceling)return;polling=true;
      try{
        const h=await getJson(c,`/history/${encodeURIComponent(id)}`,15000),item=h[id];failures=0;if(canceling||done)return;
        if(item){const failure=(item.status?.messages??[]).find((m:any)=>m?.[0]==='execution_error'||m?.[0]==='execution_interrupted');if(failure)finish(Error(failure[0]==='execution_interrupted'?'Cancelado.':'O ComfyUI informou falha ao executar o fluxo.'));else if(item.status?.completed||item.outputs&&Object.keys(item.outputs).length)finish(undefined,item);}
      }catch{if(++failures>=5)finish(Error('O ComfyUI ficou indisponível. O trabalho não foi reenviado; confira a fila no servidor.'));}
      finally{polling=false;if(!done)poll=setTimeout(inspect,1500);}
    };
    ws.on('error',()=>aoProgresso({etapa:'Consultando o histórico do ComfyUI…'}));
    ws.on('message',(raw,binary)=>{if(binary||done||canceling)return;let m:any;try{m=JSON.parse(String(raw));}catch{return;}const d=m?.data;if(!d||d.prompt_id!==id)return;
      if(m.type==='execution_start')aoProgresso({etapa:'Gerando…',porcentagem:0});
      if(m.type==='progress'&&Number.isFinite(d.max)&&d.max>0&&Number.isFinite(d.value))aoProgresso({etapa:'Gerando…',porcentagem:Math.max(0,Math.min(99,Math.round(d.value/d.max*100)))});
      if(m.type==='executing'&&typeof d.node==='string'&&fluxo[d.node])aoProgresso({etapa:`Etapa: ${String(fluxo[d.node]._meta?.title??fluxo[d.node].class_type).slice(0,160)}`});
      if(m.type==='execution_error')finish(Error('O ComfyUI informou falha ao executar o fluxo.'));
      if(m.type==='execution_interrupted')finish(Error('Cancelado.'));
      if(m.type==='execution_success'||m.type==='executing'&&d.node===null){clearTimeout(poll);void inspect();}
    });
    aoProgresso({etapa:Number.isFinite(j.number)?`Na fila do ComfyUI (posição ${j.number})`:'Trabalho aceito pelo ComfyUI'});
    void inspect();
  });
}
export async function executar(target:ComfyTarget,fluxo:Record<string,any>,aoProgresso:(p:{porcentagem?:number;etapa:string})=>void,sinal?:AbortSignal):Promise<ArquivoGerado[]>{
  const history=await executeHistory(target,fluxo,aoProgresso,sinal),files=outputFiles(history);
  if(!files.length)throw Error('O fluxo terminou sem arquivo de saída. Confira os nós Save Image ou Save Video.');
  return files;
}
