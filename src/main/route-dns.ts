import https from 'node:https';
import tls from 'node:tls';
import {isIP,type Socket} from 'node:net';
import {randomInt} from 'node:crypto';
import {encode,decode,RECURSION_DESIRED} from 'dns-packet';
import {upstreamTunnel,proxyErrors,type Destination} from './proxy-tunnel';
import type {Credentials} from './proxy-credentials';
import type {ProxyEndpoint} from '../shared/proxy';

export function destination(raw:string,port:number):Destination{
  const host=raw.replace(/^\[|\]$/g,''),family=isIP(host);
  let wire:Buffer;
  if(family===4)wire=Buffer.from([1,...host.split('.').map(Number)]);
  else if(family===6){
    // The wire representation is the final 16 bytes of an encoded AAAA record.
    const record=encode({type:'response',answers:[{name:'ip',type:'AAAA',data:host}]});
    wire=Buffer.concat([Buffer.from([4]),record.subarray(-16)]);
  }else{
    const name=Buffer.from(host,'ascii');
    if(!name.length||name.length>253||!/^[a-z0-9._-]+$/i.test(host))throw Error(proxyErrors.dns);
    wire=Buffer.concat([Buffer.from([3,name.length]),name]);
  }
  return {host:family===6?'['+host+']':host,port,address:Buffer.concat([wire,Buffer.from([port>>8,port&255])])};
}

// Only the resolver's bootstrap address may use the system (or upstream proxy) resolver.
// The TLS handshake always checks the original resolver name.
export async function resolveRouteHost(endpoint:string,name:string,proxy?:ProxyEndpoint,credentials?:Credentials,signal?:AbortSignal){
  signal?.throwIfAborted();
  const literal=name.replace(/^\[|\]$/g,'');
  if(isIP(literal))return literal;
  const url=new URL(endpoint),host=url.hostname.replace(/^\[|\]$/g,'');
  const agent=new https.Agent({keepAlive:false}),sockets=new Set<Socket>();
  const controller=new AbortController();
  const stop=()=>{controller.abort();for(const socket of sockets)socket.destroy();agent.destroy();};
  signal?.addEventListener('abort',stop,{once:true});
  const timer=setTimeout(stop,6500);
  const track=(socket:Socket)=>{sockets.add(socket);socket.on('error',()=>{});if(controller.signal.aborted)socket.destroy();return socket;};
  const ca=[...tls.getCACertificates('default'),...tls.getCACertificates('system')];
  try{
    for(const type of ['A','AAAA'] as const){
      if(proxy){
        const socket=await upstreamTunnel(proxy,destination(host,Number(url.port||443)),credentials,track);
        agent.createConnection=()=>track(tls.connect({socket,host,servername:isIP(host)?undefined:host,ca,
          checkServerIdentity:(_,cert)=>tls.checkServerIdentity(host,cert)}));
      }
      const id=randomInt(65536);
      const body=encode({id,type:'query',flags:RECURSION_DESIRED,questions:[{type,name}]});
      const reply=await new Promise<Buffer>((resolve,reject)=>{
        const req=https.request(url,{method:'POST',agent,ca,signal:controller.signal,headers:{Accept:'application/dns-message',
          'Content-Type':'application/dns-message','Content-Length':body.length}},res=>{
          if(res.statusCode!==200||res.headers['content-type']?.split(';')[0].trim()!=='application/dns-message'){res.destroy();reject(Error());return;}
          const chunks:Buffer[]=[];let size=0;
          res.on('data',(part:Buffer)=>{size+=part.length;if(size>65535){res.destroy();reject(Error());}else chunks.push(part);});
          res.once('error',reject);res.once('end',()=>resolve(Buffer.concat(chunks)));
        });
        req.once('error',reject);req.end(body);
      });
      const packet=decode(reply),question=packet.questions?.[0];
      const normalize=(s:string)=>s.toLowerCase().replace(/\.$/,'');
      if(packet.type!=='response'||packet.id!==id||packet.flag_tc||(packet.flags!&15)!==0||packet.questions?.length!==1||
         !question||question.type!==type||normalize(question.name)!==normalize(name))throw Error();
      let owner=normalize(name);
      for(let i=0;i<16;i++){
        const records=(packet.answers??[]).filter(a=>normalize(a.name)===owner && 'class' in a && a.class==='IN');
        const answer=records.find(a=>a.type===type);
        if(answer && 'data' in answer && typeof answer.data==='string' && isIP(answer.data)===(type==='A'?4:6))return answer.data;
        const alias=records.find(a=>a.type==='CNAME');
        if(!alias || !('data' in alias) || typeof alias.data!=='string')break;
        owner=normalize(alias.data);
      }
    }
  }catch(err){if(err instanceof Error && Object.values(proxyErrors).includes(err.message))throw err;}
  finally{signal?.removeEventListener('abort',stop);clearTimeout(timer);stop();}
  throw Error(proxyErrors.dns);
}
