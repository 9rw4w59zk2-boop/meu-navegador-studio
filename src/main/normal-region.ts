import {resolveRouteHost,destination} from './route-dns';
import https from 'node:https';
import tls from 'node:tls';
import {isIP,type Socket} from 'node:net';
import {proxyErrors,upstreamTunnel} from './proxy-tunnel';
import {parseIpRegion} from './ip-region';
import type {Credentials} from './proxy-credentials';
import type {ProxyEndpoint} from '../shared/proxy';
import type {IpRegionPolicy} from '../shared/identity';

// No profile cookies, redirects or scripts. CONNECT sends the observer's name to the proxy.
export async function normalRegion(policy:IpRegionPolicy,language:string|undefined,endpoint?:ProxyEndpoint,credentials?:Credentials,dns?:string){
  if(policy.requireProxy&&!endpoint)throw Error('Identidade regional: o proxy obrigatório está indisponível.');
  const url=new URL(policy.endpoint);
  if(url.protocol!=='https:' || url.username || url.password)throw Error('Identidade regional: observador HTTPS inválido.');
  // A single HTTPS observer request can fail transiently through rotating
  // proxy endpoints. Retry ONLY this idempotent GET, with a new tunnel/TLS
  // handshake each time. Never retry certificate/authentication failures,
  // bypass the proxy, or change the profile's stored identity.
  const retryable=(err:unknown)=>{
    if(!(err instanceof Error)||err instanceof SyntaxError||err instanceof RangeError)return false;
    if(err.message===proxyErrors.auth||err.message===proxyErrors.cert)return false;
    if(/certificado|certificate|HTTP 200|resposta excessiva|inválid|autentica/i.test(err.message))return false;
    const code=(err as NodeJS.ErrnoException).code??'';
    if(/CERT|ISSUER|SELF_SIGNED|VERIFY_LEAF|ALTNAME|UNABLE_TO_VERIFY/i.test(code))return false;
    // Unknown network errors from Node/proxy implementations can omit 'code'.
    // A fresh tunnel is still safe for a read-only GET; never for postRenewal.
    return !code || err.message===proxyErrors.connection || err.message===proxyErrors.timeout ||
      /ECONNRESET|ETIMEDOUT|EPIPE|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ABORT_ERR|UND_ERR_SOCKET/.test(code);
  };
  let lastError:unknown;
  for(let attempt=1;attempt<=3;attempt++){
  try{
    const raw=await withRoute(url,endpoint,credentials,dns,(agent,ca,signal)=>new Promise<string>((resolve,reject)=>{
      const req=https.get(url,{agent,ca,signal,headers:{Accept:'application/json'}},response=>{
        if(response.statusCode!==200 || !/^application\/json\b/i.test(response.headers['content-type']??'')){
          reject(Error('Identidade regional: o observador não devolveu JSON com HTTP 200.'));response.destroy();return;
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
    lastError=err;
    if(attempt<3 && retryable(err)){
      // Fresh socket and fresh upstream tunnel on next attempt.
      await new Promise(resolve=>setTimeout(resolve,attempt*450));
      continue;
    }
    break;
  }
  }
  {
    const err=lastError;
    if(err instanceof Error && err.message.startsWith('Identidade regional:'))throw err;
    if(err instanceof Error && Object.values(proxyErrors).includes(err.message))throw Error('Identidade regional: '+err.message);
    const code=(err as NodeJS.ErrnoException)?.code;
    // A certificate failure is not an IP/locale failure. Keep TLS verification
    // enabled; never fall back to direct traffic for a proxied profile.
    if(code && /CERT|ISSUER|SELF_SIGNED|VERIFY_LEAF|ALTNAME|UNABLE_TO_VERIFY|CERT_HAS_EXPIRED/.test(code))
      throw Error('Identidade regional: certificado HTTPS inválido ao consultar '+url.hostname+' pelo proxy ('+code+'). Confira data/hora do Windows, certificado do serviço e inspeção TLS da rota.');
    if(code==='ETIMEDOUT'||code==='ABORT_ERR'||code==='ECONNRESET')
      throw Error('Identidade regional: tempo esgotado ou conexão interrompida ao consultar '+url.hostname+' pelo proxy ('+code+').');
    if(code==='ENOTFOUND'||code==='EAI_AGAIN')
      throw Error('Identidade regional: o nome do observador '+url.hostname+' não foi resolvido ('+code+').');
    throw Error('Identidade regional: o observador HTTPS não confirmou a rota'+(code?' ('+code+')':'')+'.');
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
