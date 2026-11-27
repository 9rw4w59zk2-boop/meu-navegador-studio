import {mediaKinds,type MediaKind,type MediaPolicy} from '../shared/media';

export async function observeMedia() {
  const permissions=await Promise.all(mediaKinds.map(async name=>{
    if(!navigator.permissions?.query)return 'API indisponível';
    try{return (await navigator.permissions.query({name:name as PermissionName})).state;}
    catch(e){return e instanceof TypeError?'Consulta indisponível':'Falha na coleta';}
  }));
  let devices:{kind:string;label:string;deviceId:string;groupIdVisible:boolean}[]|null=null;
  let enumeration='API indisponível';
  if(navigator.mediaDevices?.enumerateDevices) {
    try {
      devices=(await navigator.mediaDevices.enumerateDevices()).map(d=>({kind:d.kind,label:d.label,
        deviceId:d.deviceId===''?'vazio':['default','communications'].includes(d.deviceId)?d.deviceId:'presente',groupIdVisible:!!d.groupId}));
      enumeration='Medida';
    }catch(e){enumeration=e instanceof DOMException?'Falha na coleta · '+e.name:'Falha na coleta';}
  }
  return {at:new Date().toISOString(),origin:location.origin,permissions:{camera:permissions[0],microphone:permissions[1]},devices,enumeration};
}
export type MediaRead=Awaited<ReturnType<typeof observeMedia>>;
export async function testMedia(kind:MediaKind,policy:MediaPolicy) {
  const before=await observeMedia();
  let error:string|null=null, nativeReason:string|null=null,live=false;
  try{
    if(!navigator.mediaDevices?.getUserMedia)error='API indisponível';
    else {
      const stream=await navigator.mediaDevices.getUserMedia(kind==='camera'?{video:true}:{audio:true});
      try{live=stream.getTracks().some(t=>t.kind===(kind==='camera'?'video':'audio') && t.readyState==='live');}
      finally{stream.getTracks().forEach(t=>t.stop());}
    }
  }catch(e){
    error=e instanceof DOMException?e.name:'Falha na coleta';
    if(e instanceof DOMException && ['Permission denied by system','Permission denied by user','Device in use','Device was removed'].includes(e.message))
      nativeReason=e.message;
  }
  const after=await observeMedia();
  let result='Causa indeterminada';
  if(live)result=policy[kind]==='block'?'Divergência · captura com bloqueio configurado':'Captura autorizada e encerrada';
  else if(error==='NotAllowedError' && policy[kind]==='block')result='Acesso recusado com bloqueio configurado';
  else if(nativeReason==='Permission denied by system')result='Acesso recusado pelo Windows segundo o Chromium';
  else if(nativeReason==='Permission denied by user')result='Autorização recusada para o site';
  else if(error==='NotAllowedError')result=before.permissions[kind]==='prompt' && after.permissions[kind]==='denied'
    ?'Autorização recusada durante o pedido':'Sem autorização efetiva · origem da recusa indeterminada';
  else if(error==='NotFoundError')result='Dispositivo indisponível para esta solicitação';
  else if(error==='NotReadableError')result='Dispositivo inacessível · causa indeterminada';
  else if(error==='API indisponível')result=error;
  return {kind,live,error,nativeReason,result,before,after};
}
export type MediaTrial=Awaited<ReturnType<typeof testMedia>>;
