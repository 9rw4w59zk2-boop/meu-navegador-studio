// OBS 5.x, somente o OBS local. Nenhum comando é enviado a páginas ou perfis.
import {createHash,randomUUID} from 'node:crypto';
const sha = value=>createHash('sha256').update(value,'utf8').digest('base64');
export const obsAuthentication=(password,salt,challenge)=>sha(sha(password+salt)+challenge);
export function readObs(password='',Socket=WebSocket){
  if(typeof password!=='string'||password.length>1024)throw Error('Senha OBS inválida.');
  return new Promise((resolve,reject)=>{
    const socket=new Socket('ws://127.0.0.1:4455','obswebsocket.json');
    let ended=false,identified=false;const pending=new Map(),results={};
    const finish=(error,value)=>{if(ended)return;ended=true;clearTimeout(timer);try{socket.close();}catch{}error?reject(error):resolve(value);};
    const timer=setTimeout(()=>finish(Error('OBS não respondeu. Verifique o servidor WebSocket local e a senha.')),8000);
    const send=(op,d)=>socket.send(JSON.stringify({op,d}));
    socket.addEventListener('error',()=>finish(Error('Não consegui conectar ao OBS local na porta 4455.')));
    socket.addEventListener('close',()=>finish(Error('Conexão OBS encerrada. Verifique a senha.')));
    socket.addEventListener('message',event=>{
      if(ended)return;
      try{
        if(typeof event.data!=='string')return;const msg=JSON.parse(event.data),d=msg.d??{};
        if(msg.op===0){const a=d.authentication;send(1,{rpcVersion:1,eventSubscriptions:0,...(a?{authentication:obsAuthentication(password,a.salt,a.challenge)}:{})});}
        if(msg.op===2&&!identified){identified=true;for(const [key,requestType,requestData] of [['version','GetVersion'],['stream','GetStreamStatus'],['stats','GetStats'],['scenes','GetSceneList'],['channels','CallVendorRequest',{vendorName:'obs-multi-rtmp',requestType:'GetTargets',requestData:{}}]]){const requestId=randomUUID();pending.set(requestId,key);send(6,{requestId,requestType,requestData});}}
        if(msg.op===7&&pending.has(d.requestId)){
          const key=pending.get(d.requestId);pending.delete(d.requestId);
          if(!d.requestStatus?.result&&key!=='channels')return finish(Error('OBS recusou a consulta '+key+'.'));
          results[key]=d.requestStatus?.result?d.responseData:null;
          if(!pending.size)finish(null,normalizeObs(results));
        }
      }catch{finish(Error('Resposta inválida do OBS.'));}
    });
  });
}
const numeric=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
export function normalizeObs(r){
  const channels=r.channels?.responseData?.targets;
  return {version:typeof r.version?.obsVersion==='string'?r.version.obsVersion:null,
    live:r.stream?.outputActive===true,reconnecting:r.stream?.outputReconnecting===true,
    cpu:numeric(r.stats?.cpuUsage),fps:numeric(r.stats?.activeFps),dropped:numeric(r.stream?.outputSkippedFrames),
    scene:typeof r.scenes?.currentProgramSceneName==='string'?r.scenes.currentProgramSceneName:null,
    scenes:Array.isArray(r.scenes?.scenes)?r.scenes.scenes.filter(c=>typeof c?.sceneName==='string').map(c=>c.sceneName).slice(0,100):[],
    pluginAvailable:Array.isArray(channels),channels:Array.isArray(channels)?channels.slice(0,100).map(c=>({...(typeof c.id==='string'?{id:c.id}:{}),name:String(c.name??'Canal'),live:c.live===true,bitrate:numeric(c.kbps)})):[]};
}
export function obsCommand(password,action,target,Socket=WebSocket){
  if(typeof password!=='string'||password.length>1024)throw Error('Senha OBS inválida.');
  let requestType,requestData={};
  if(action==='start')requestType='StartStream';else if(action==='stop')requestType='StopStream';
  else if(action==='scene'&&typeof target==='string'&&target.trim()&&target.length<=200){requestType='SetCurrentProgramScene';requestData={sceneName:target};}
  else if(['startChannel','stopChannel'].includes(action)&&typeof target==='string'&&target.trim()&&target.length<=200){requestType='CallVendorRequest';requestData={vendorName:'obs-multi-rtmp',requestType:action==='startChannel'?'StartTarget':'StopTarget',requestData:{id:target}};}
  else throw Error('Comando OBS inválido.');
  return new Promise((resolve,reject)=>{
    const socket=new Socket('ws://127.0.0.1:4455','obswebsocket.json');const requestId=randomUUID();let ended=false,sent=false;
    const finish=(error)=>{if(ended)return;ended=true;clearTimeout(timer);try{socket.close();}catch{}error?reject(error):resolve();};
    const timer=setTimeout(()=>finish(Error('OBS não confirmou o comando. Confira o estado antes de repetir.')),8000);
    const send=(op,d)=>socket.send(JSON.stringify({op,d}));
    socket.addEventListener('error',()=>finish(Error('Não consegui conectar ao OBS.')));socket.addEventListener('close',()=>finish(Error('Conexão OBS encerrada.')));
    socket.addEventListener('message',event=>{if(ended)return;try{const msg=JSON.parse(event.data),d=msg.d??{};if(msg.op===0){const a=d.authentication;send(1,{rpcVersion:1,eventSubscriptions:0,...(a?{authentication:obsAuthentication(password,a.salt,a.challenge)}:{})});}else if(msg.op===2&&!sent){sent=true;send(6,{requestId,requestType,requestData});}else if(msg.op===7&&d.requestId===requestId){if(!d.requestStatus?.result||(requestType==='CallVendorRequest'&&d.responseData?.responseData?.ok!==true))finish(Error('O OBS ou plugin recusou o comando.'));else finish();}}catch{finish(Error('Resposta inválida do OBS.'));}});
  });
}
