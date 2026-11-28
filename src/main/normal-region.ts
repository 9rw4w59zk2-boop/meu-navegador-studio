import {resolveRouteHost,destination} from './route-dns';
import https from 'node:https';
import tls from 'node:tls';
import {isIP,type Socket} from 'node:net';
import {proxyErrors,upstreamTunnel} from './proxy-tunnel';
import {parseIpRegion} from './ip-region';
import type {Credentials} from './proxy-credentials';
import type {ProxyEndpoint} from '../shared/proxy';
import type {IpRegionPolicy} from '../shared/identity';

export function isRegionJsonContentType(contentType:string|undefined):boolean {
  return /^application\/(?:json|vnd\.maxmind\.com-(?:city|insights)\+json)(?:\s*;|$)/i.test(contentType??'');
}

// No profile cookies, redirects or scripts. CONNECT sends the observer's name to the proxy.
export async function normalRegion(policy:IpRegionPolicy,language:string|undefined,endpoint?:ProxyEndpoint,credentials?:Credentials,dns?:string){
  if(policy.requireProxy&&!endpoint)throw Error('Identidade regional: o proxy obrigatório está indisponível.');
  const url=new URL(policy.endpoint);
  if(url.protocol!=='https:' || url.username || url.password)throw Error('Identidade regional: observador HTTPS inválido.');
  try{
    const raw=await withRoute(url,endpoint,credentials,dns,(agent,ca,signal)=>new Promise<string>((resolve,reject)=>{
      const req=https.get(url,{agent,ca,signal,headers:{Accept:'application/json'}},response=>{
        if(response.statusCode===429){
          reject(Error('Identidade regional: limite HTTP 429 atingido pelo serviço regional.'));response.destroy();return;
        }
        if(response.statusCode!==200){
          reject(Error('Identidade regional: serviço regional devolveu HTTP '+response.statusCode+'.'));response.destroy();return;
        }
        if(!isRegionJsonContentType(response.headers['content-type'])){
          reject(Error('Identidade regional: o observador não devolveu JSON.'));response.destroy();return;
        }
        const chunks:Buffer[]=[];let length=0;
        response.on('error',reject);
        response.on('data',(chunk:Buffer)=>{
          length+=chunk.length;
          if(length>8192){reject(Error('Identidade regional: resposta excessiva.'));response.destroy();return;}
          chunks.push(chunk);
        });
        response.once('end',()=>resolve(Buffer.concat(chunks).toString('utf8')));
      });
      req.once('error',reject);
    }));
    return parseIpRegion(raw,policy,language);
  }catch(err){
    if(err instanceof Error && err.message.startsWith('Identidade regional:'))throw err;
    if(err instanceof Error && Object.values(proxyErrors).includes(err.message))throw Error('Identidade regional: '+err.message);
    const code=(err as NodeJS.ErrnoException)?.code;
    if(code && /CERT|ISSUER|SELF_SIGNED|VERIFY_LEAF/.test(code))
      throw Error('Identidade regional: o certificado HTTPS do observador não é válido para esta conexão.');
    throw Error('Identidade regional: a rota não confirmou os dados do observador HTTPS.');
  }
}

async function withRoute<T>(url:URL,endpoint:ProxyEndpoint|undefined,credentials:Credentials|undefined,dns:string|undefined,
  request:(agent:https.Agent,ca:string[],signal:AbortSignal)=>Promise<T>):Promise<T>{
  const controller=new AbortController();
  const sockets=new Set<Socket>();
  const agent=new https.Agent({keepAlive:false});
  function track(socket:Socket){
    sockets.add(socket);
    socket.once('close',()=>sockets.delete(socket));
    if(controller.signal.aborted)socket.destroy();
    return socket;
  }
  const timer=setTimeout(()=>{controller.abort();for(const socket of sockets)socket.destroy();},12000);
  try{
    const host=url.hostname.replace(/^\[|\]$/g,''),port=Number(url.port||443);
    const ca=[...tls.getCACertificates('default'),...tls.getCACertificates('system')];
    const address=dns?await resolveRouteHost(dns,host,endpoint,credentials,controller.signal):host;
    if(endpoint){
      const socket=await upstreamTunnel(endpoint,destination(address,port),credentials,track);
      agent.createConnection=()=>tls.connect({socket,host,servername:isIP(host)?undefined:host,ca,
        checkServerIdentity:(_,certificate)=>tls.checkServerIdentity(host,certificate)});
    }else if(dns){
      agent.createConnection=()=>track(tls.connect({host:address,port,servername:isIP(host)?undefined:host,ca,
        checkServerIdentity:(_,certificate)=>tls.checkServerIdentity(host,certificate)}));
    }
    return await request(agent,ca,controller.signal);
  }finally{clearTimeout(timer);agent.destroy();for(const socket of sockets)socket.destroy();}
}

// Provider credentials are confined to the upstream tunnel. Do not follow redirects,
// replay the POST, or read a response body into application logs.
export function postRenewal(raw:string,endpoint:ProxyEndpoint,credentials?:Credentials,dns?:string,bearer?:string){
  const url=new URL(raw);
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw Error('Serviço de renovação inválido.');
  if(bearer&&!/^[-A-Za-z0-9._~+/]+=*$/.test(bearer))throw Error('Token de renovação inválido.');
  if(url.pathname==='/')url.pathname='/rotate';
  return withRoute(url,endpoint,credentials,dns,(agent,ca,signal)=>new Promise<{status:number;retry?:string}>((ok,fail)=>{
    const req=https.request(url,{agent,ca,signal,method:'POST',headers:{'Content-Length':'0',...(bearer?{Authorization:'Bearer '+bearer}:{})}},res=>{
      ok({status:res.statusCode??0,retry:res.headers['retry-after']});res.destroy();
    });
    req.on('error',fail);req.end();
  }));
}
