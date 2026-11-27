// Integrações de produção próprias. Não executa comandos de navegador.
export function httpsOrigin(value) {
  if(typeof value!=='string'||value.length>2048)throw Error('Informe a origem HTTPS do serviço.');
  let u;try{u=new URL(value);}catch{throw Error('Endereço inválido.');}
  if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error('Use somente uma origem HTTPS, sem usuário, senha, caminho ou parâmetros.');
  return u.origin;
}
export function serviceToken(value){if(typeof value!=='string'||value.length>4096||/[\r\n]/.test(value))throw Error('Credencial inválida.');return value;}
export async function serviceRequest(origin,route,init={},token='',fetcher=fetch){
  const base=httpsOrigin(origin);serviceToken(token);
  if(typeof route!=='string'||!route.startsWith('/')||route.startsWith('//')||new URL(route,base).origin!==base)throw Error('Rota inválida.');
  const headers=new Headers(init.headers);if(token)headers.set('Authorization','Bearer '+token);
  const result=await fetcher(new URL(route,base),{...init,headers,redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!result.ok)throw Error('Serviço respondeu HTTP '+result.status+'.');return result;
}
export function normalizeVps(data,name){
  if(typeof name!=='string'||!name.trim()||name.length>200)throw Error('Informe o nome da sua live.');
  const matches=Array.isArray(data?.lives)?data.lives.filter(l=>l&&l.nome===name):[];
  if(matches.length!==1||typeof matches[0].ligada!=='boolean')throw Error('Live não encontrada ou ambígua no painel.');
  const live=matches[0];return {name,live:live.ligada,destinations:Array.isArray(live.destinos)?live.destinos.filter(d=>d?.ativo===true&&d.temChave===true).slice(0,100).map(d=>({platform:String(d.plataforma??'Destino').slice(0,100),state:String(d.estado??'Indisponível').slice(0,100)})):[]};
}
export async function readVps(origin,name,password,fetcher=fetch){
  if(!serviceToken(password))throw Error('Informe a senha do painel.');
  const login=await serviceRequest(origin,'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({senha:password})},'',fetcher);
  const sid=/(?:^|,\s*)sid=([a-f0-9]+)(?=;|,|$)/i.exec(login.headers.get('set-cookie')??'')?.[1];
  if(!sid)throw Error('O painel não confirmou uma sessão.');
  const data=await (await serviceRequest(origin,'/api/estado',{headers:{Cookie:'sid='+sid}},'',fetcher)).json();return normalizeVps(data,name);
}
export function composePrompt(kind,description,style,details){
  if(!['image','edit','video'].includes(kind)||typeof description!=='string'||!description.trim()||description.length>8000||typeof style!=='string'||style.length>2000||typeof details!=='string'||details.length>2000)throw Error('Preencha os campos do prompt.');
  const prefix={image:'Imagem',edit:'Edição de imagem',video:'Vídeo'}[kind];
  return [prefix+': '+description.trim(),style.trim()?'Estilo: '+style.trim():'',details.trim()?'Detalhes: '+details.trim():'',kind==='edit'?'Preserve os elementos não solicitados.':''].filter(Boolean).join('\n');
}
export function remoteHost(value){if(typeof value!=='string'||value.length>253||!/^([a-z0-9](?:[a-z0-9-]{0,62})(?:\.[a-z0-9](?:[a-z0-9-]{0,62}))*)$/i.test(value))throw Error('Informe o nome ou IPv4 do seu computador.');return value;}
// TextGenerate e PreviewAny são opcionais no ComfyUI. Nada é instalado automaticamente.
export async function generatePrompt(request,description,kind,model,wait=ms=>new Promise(r=>setTimeout(r,ms))){
  const text=composePrompt(kind,description,'','');
  if(typeof model!=='string'||!model.trim()||model.length>300)throw Error('Informe o arquivo do modelo de texto instalado.');
  const info=await (await request('/object_info')).json();
  const choices=info?.CLIPLoader?.input?.required?.clip_name;
  const models=Array.isArray(choices?.[0])?choices[0]:choices?.[1]?.options;
  if(!info?.TextGenerate||!info?.PreviewAny||!Array.isArray(models)||!models.includes(model))throw Error('TextGenerate, PreviewAny ou o modelo indicado não está disponível neste ComfyUI.');
  const graph={'1':{class_type:'CLIPLoader',inputs:{clip_name:model,type:'ltxv',device:'default'}},'2':{class_type:'TextGenerate',inputs:{clip:['1',0],prompt:'Write one detailed English creative prompt for the following request. Preserve all requested details and quoted text. Return only the prompt.\n'+text,max_length:320,sampling_mode:'on','sampling_mode.temperature':0.7,'sampling_mode.top_k':64,'sampling_mode.top_p':0.95,'sampling_mode.min_p':0.05,'sampling_mode.repetition_penalty':1.05,'sampling_mode.seed':1,'sampling_mode.presence_penalty':0,thinking:false,use_default_template:true,mtp:'auto'}},'3':{class_type:'PreviewAny',inputs:{source:['2',0]}}};
  const data=await (await request('/prompt',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt:graph})})).json();
  const id=data?.prompt_id;if(typeof id!=='string'||! /^[a-zA-Z0-9_-]{1,100}$/.test(id))throw Error('ComfyUI não aceitou o fluxo de texto.');
  for(let i=0;i<80;i++){await wait(1500);const history=await (await request('/history/'+encodeURIComponent(id))).json();const entry=history?.[id];if(!entry)continue;const output=entry.outputs?.['3']?.text?.[0];if(typeof output==='string'&&output.trim())return output.trim().slice(0,12000);if(entry.status?.status_str==='error'||entry.status?.completed)throw Error('Fluxo de texto concluído sem resultado. Confira o ComfyUI.');}
  throw Error('Sem resultado no prazo. O trabalho pode continuar na fila do ComfyUI.');
}
