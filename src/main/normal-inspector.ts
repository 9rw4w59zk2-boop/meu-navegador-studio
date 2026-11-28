import {localRtcSession} from './rtc-inspector';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import type { LocalWebgl } from '../shared/identity';
import {createServer} from 'node:http';
import {loopbackClient} from './profile-proxy-bridge';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import type { ResolvedGraphicsPreset } from '../shared/gpu-capabilities';
import {acceptAgentHints,agentHeaders,compareAgent,readAgent,verifyNativeAgent,type HeadersRead} from '../shared/browser-identity';
import {normalInspectorPage,type ProfileDiagnostics} from './normal-inspector-page';

// This page reads its own window. It has no administrative channel to the central.
export async function serveNormalInspector(id:string,owners:()=>Promise<number[]>,country:()=>string|undefined,version:string,graphicsAtStartup:ResolvedGraphicsPreset,localWebgl?:LocalWebgl,webgpu:'Real'|'Reduzido'|'Block'='Real',ipPosition?:()=>{latitude:number;longitude:number;accuracy:number|null}|undefined,profile?:ProfileDiagnostics){
  const agentScript=await readFile(join(__dirname,'normal-agent.js'));
  const token=randomBytes(24).toString('hex');
  const nonce=randomBytes(16).toString('hex');
  const rtc=localRtcSession(profile?.rtcRoute==='direct'||profile?.rtcRoute==='local-proxy');
  let closed=false;
  let gate:{phase:string;path:string;checked:boolean;target:string;full:boolean;realGL:boolean;webgl2Blocked:boolean;initial?:HeadersRead;finish:(ok:boolean)=>void}|undefined;
  const server=createServer(async(req,res)=>{
    const verification=gate && req.url===gate.path && (req.method==='GET'||req.method==='POST')?gate:undefined;
    const opened=gate?.checked && req.method==='POST' && req.url===gate.path+'/opened'?gate:undefined;
    const rtcRequest=req.method==='POST' && req.url==='/'+token+'/rtc';
    if(closed || req.headers.host!==authority || (!rtcRequest && !opened && !verification && (req.method!=='GET' ||
        !['/'+token,'/'+token+'/agent','/'+token+'/agent.js'].includes(req.url??'')))){
      res.writeHead(404).end();return;
    }
    if(verification)verification.phase='identificação do processo local';
    try{
      const pid=await loopbackClient(req.socket);
      if(!pid || !(await owners()).includes(pid)){res.writeHead(403).end();return;}
    }catch{res.writeHead(503).end();return;}
    if(closed){res.writeHead(410).end();return;}
    if(opened){
      if(gate!==opened || req.headers.origin!=='http://'+authority || req.headers['x-inspector-nonce']!==nonce){
        res.writeHead(403).end();return;
      }
      res.writeHead(204).end();
      opened.finish(true);
      return;
    }
    if(rtcRequest){
      if(req.headers.origin!=='http://'+authority || req.headers['x-inspector-nonce']!==nonce){
        res.writeHead(403).end();return;
      }
      try{
        const data=await rtc.run(req.headers['x-inspector-rtc'],req.headers['x-inspector-id']);
        res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end(JSON.stringify(data));
      }catch{res.writeHead(409).end();}
      return;
    }
    if(verification){
      if(gate!==verification){res.writeHead(410).end();return;}
      const active=verification;
      if(req.method==='GET'){
        active.phase='leitura das políticas pela página';
        active.initial=agentHeaders(req.headers);
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Accept-CH':acceptAgentHints,'Cache-Control':'no-store',
          'Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; connect-src 'self'; script-src 'nonce-"+nonce+"'"});
        const checkGL=active.realGL?"data.realGL=['webgl','webgl2'].map(api=>{const gl=document.createElement('canvas').getContext(api);if(!gl)return null;const ext=gl.getExtension('WEBGL_debug_renderer_info');return !!ext && [ext.UNMASKED_VENDOR_WEBGL,ext.UNMASKED_RENDERER_WEBGL].every(k=>Boolean(gl.getParameter(k)));});":"";
        const checkRtc=profile?.rtcRequested==='blocked'?
          'try{new RTCPeerConnection({iceServers:[]}).close();data.rtcBlocked=false}catch(e){data.rtcBlocked=e.name==="NotAllowedError";}':'';
        res.end('<!doctype html><title>Verificação do motor</title><p>Conferindo versão e plataforma…</p><script nonce="'+nonce+'">('+readAgent.toString()+')().then(async data=>{'+checkGL+checkRtc+'const r=await fetch(location.pathname,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});if(!r.ok)throw Error();location.replace(await r.json());}).catch(()=>{document.querySelector("p").textContent="O navegador não confirmou as políticas do perfil. A navegação foi interrompida.";});</script>');
        return;
      }
      if(req.headers.origin!=='http://'+authority || req.headers['content-type']!=='application/json' || !active.initial){
        res.writeHead(403).end();return;
      }
      try{
        const chunks:Buffer[]=[];let bytes=0;
        for await(const chunk of req){bytes+=chunk.length;if(bytes>16384)throw Error();chunks.push(chunk);}
        const js=JSON.parse(Buffer.concat(chunks).toString('utf8'));
        active.phase='política WebRTC';
        if(gate!==active || (profile?.rtcRequested==='blocked' && js.rtcBlocked!==true))throw Error();
        active.phase='política gráfica';
        if(active.realGL && (!Array.isArray(js.realGL) || js.realGL.length!==2 || js.realGL[0]!==true || js.realGL[1] !== (active.webgl2Blocked?null:true)))throw Error();
        active.phase='versão e plataforma';
        verifyNativeAgent(compareAgent({profileId:id,engine:profile?.engine??'privacy160',version,executable:profile?.executable??'Privacy160',source:'versão verificada na abertura'},
          js,active.initial,agentHeaders(req.headers)),active.full);
        const inspectorTarget=active.target==='http://'+authority+'/'+token;
        active.checked=inspectorTarget;
        active.phase='abertura da página final';
        const destination=inspectorTarget?active.target+'#confirmar-'+active.path.split('/').pop():active.target;
        res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(destination));
        if(!inspectorTarget)active.finish(true);
      }catch{res.writeHead(409).end();active.finish(false);}
      return;
    }
    if(req.url==='/'+token+'/agent.js'){
      res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      res.end(agentScript);return;
    }
    if(req.url==='/'+token+'/agent'){
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      res.end(JSON.stringify(agentHeaders(req.headers)));return;
    }
    res.writeHead(200,{'Accept-CH':acceptAgentHints,'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
      'Referrer-Policy':'no-referrer','X-Frame-Options':'DENY',
      'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; connect-src 'self'; script-src 'nonce-"+nonce+"'"});
    res.end(normalInspectorPage({id,nonce,version,profile,graphicsAtStartup,localWebgl,webgpu,assetPath:'/'+token+'/agent.js',initialAgent:agentHeaders(req.headers),ipPosition:ipPosition?.(),country:country()??null,acceptLanguage:req.headers['accept-language']??null}));
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const addr=server.address();
  if(!addr || typeof addr==='string')throw Error('Inspector local indisponível.');
  const authority='127.0.0.1:'+addr.port;
  return {authority,url:'http://'+authority+'/'+token,verifyBeforeNavigation(target:string,full:boolean,realGL=false,webgl2Blocked=false){
    if(closed)throw Error('Inspector encerrado.');
    gate?.finish(false);
    const path='/'+token+'/verify/'+randomBytes(16).toString('hex');
    let settle!:(ok:boolean)=>void;
    const completed=new Promise<boolean>(resolve=>{settle=resolve;});
    const active={phase:'primeira requisição do navegador',path,checked:false,target,full,realGL,webgl2Blocked,finish(ok:boolean){
      if(gate!==active)return;
      clearTimeout(timer);
      gate=undefined;
      settle(ok);
    }};
    const timer=setTimeout(()=>active.finish(false),45000);
    gate=active;
    return {url:'http://'+authority+path,completed,get phase(){return active.phase;},cancel:()=>active.finish(false)};
  },close(){closed=true;void rtc.close();gate?.finish(false);server.close();server.closeAllConnections();}};
}
