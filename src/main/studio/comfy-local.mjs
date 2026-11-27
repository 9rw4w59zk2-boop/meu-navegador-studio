// Serviço de criação de mídia local. Sem acesso à navegação ou aos perfis.
export function comfyBase(port) {
  if (port!==8188 && port!==8000) throw Error('Selecione a porta local 8188 ou 8000.');
  return `http://127.0.0.1:${port}`;
}
export function validateWorkflow(text) {
  if(typeof text!=='string'||Buffer.byteLength(text)>2*1024*1024)throw Error('Fluxo inválido ou maior que 2 MB.');
  let graph;try{graph=JSON.parse(text);}catch{throw Error('JSON inválido.');}
  if(!graph||typeof graph!=='object'||Array.isArray(graph))throw Error('Exporte o workflow no formato API do ComfyUI.');
  const nodes=Object.entries(graph);
  if(!nodes.length||nodes.length>500||nodes.some(([id,n])=>!/^\d+(?::\d+)*$/.test(id)||!n||typeof n.class_type!=='string'||!n.inputs||typeof n.inputs!=='object'||Array.isArray(n.inputs)))throw Error('Exporte um workflow válido no formato API do ComfyUI.');
  return graph;
}
export function getOutputs(entry) {
  const result=[];
  for(const node of Object.values(entry?.outputs??{}))for(const values of Object.values(node??{}))if(Array.isArray(values))for(const item of values){
    if(item?.type==='output'&&typeof item.filename==='string'&&/^[^\\/\x00-\x1f]+\.(png|jpg|jpeg|webp|mp4|webm|mov|gif|wav|flac)$/i.test(item.filename)&&typeof item.subfolder==='string'&&!item.subfolder.split(/[\\/]/).some(p=>p==='..'||p==='.')&&!/^(?:[\\/]|[a-z]:)/i.test(item.subfolder))result.push({filename:item.filename,subfolder:item.subfolder,type:'output'});
  }
  return result.slice(0,200);
}
export function validId(id){return typeof id==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(id);}
export async function localRequest(port,path,options={}) {
  const response=await fetch(comfyBase(port)+path,{...options,redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error(`ComfyUI respondeu HTTP ${response.status}.`);
  return response;
}
