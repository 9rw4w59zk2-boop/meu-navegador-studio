import http from 'node:http';
import https from 'node:https';
import net, {type Socket} from 'node:net';
import tls from 'node:tls';
import type {ProxyEndpoint} from '../shared/proxy';
import type {Credentials} from './proxy-credentials';

export const proxyErrors = {
  auth:'Autenticação recusada pelo proxy. Confira o usuário e a senha.',
  cert:'Certificado do proxy HTTPS inválido ou sem confiança.',
  timeout:'Tempo esgotado ao conectar ao proxy.',
  connection:'Falha de conexão pelo proxy configurado.',
  dns:'O resolvedor DNS sobre HTTPS não confirmou um endereço pela rota configurada.',
  local:'Intermediário de proxy indisponível.'
};
export interface Destination {host:string;port:number;address:Buffer}
type Track=(s:Socket)=>Socket;

export function readBytes(socket:Socket,count:number):Promise<Buffer>{
  return new Promise((resolve,reject)=>{
    const parts:Buffer[]=[];let remaining=count;
    function clean(){
      socket.off('readable',read);socket.off('error',fail);socket.off('end',fail);socket.off('close',fail);
    }
    function fail(){clean();reject(new Error(proxyErrors.connection))}
    function read(){
      while(remaining && socket.readableLength){
        const part=socket.read(Math.min(socket.readableLength,remaining)) as Buffer|null;
        if(!part)break;
        parts.push(part);remaining-=part.length;
      }
      if(!remaining){clean();resolve(Buffer.concat(parts,count))}
      else if(socket.destroyed || socket.readableEnded)fail();
    }
    socket.on('readable',read);socket.once('error',fail);socket.once('end',fail);socket.once('close',fail);read();
  });
}

export async function readDestination(socket:Socket,type:number):Promise<Destination>{
  const n=type===1?4:type===4?16:type===3?(await readBytes(socket,1))[0]:0;
  if(!n)throw new Error(proxyErrors.connection);
  const bytes=await readBytes(socket,n);
  let host:string;
  if(type===1)host=[...bytes].join('.');
  else if(type===4){
    const groups=Array.from({length:8},(_,i)=>bytes.readUInt16BE(i*2).toString(16));
    host=new URL('http://['+groups.join(':')+']/').hostname;
  }
  else{
    host=bytes.toString('latin1');
    const literal=host.replace(/^\[|\]$/g,'');
    if(net.isIPv6(literal))host=new URL('http://['+literal+']/').hostname;
    else if(!/^[a-z\d._-]+$/i.test(host))throw new Error(proxyErrors.connection);
  }
  const portBytes=await readBytes(socket,2),port=portBytes.readUInt16BE();
  if(!port)throw new Error(proxyErrors.connection);
  return {host,port,address:Buffer.concat([Buffer.from(type===3?[type,n]:[type]),bytes,portBytes])};
}

// Native Chromium reports the same network error for several SOCKS failures.
// Diagnose only method negotiation after a failed, credential-free browser test.
export async function socksRequiresLogin(endpoint:ProxyEndpoint){
  async function select(methods:number[]){
    const socket=net.connect({host:endpoint.host.replace(/^\[|\]$/g,''),port:endpoint.port});
    const timer=setTimeout(()=>socket.destroy(),1200);
    try{
      socket.write(Buffer.from([5,methods.length,...methods]));
      const reply=await readBytes(socket,2);
      return reply[0]===5?reply[1]:undefined;
    }catch{return undefined}
    finally{clearTimeout(timer);socket.destroy()}
  }
  return await select([0])===255 && await select([0,2])===2;
}

function httpConnect(endpoint:ProxyEndpoint,d:Destination,track:Track,authorization?:string){
  const secure=endpoint.scheme==='https', authority=d.host+':'+d.port;
  const proxyHost=endpoint.host.replace(/^\[|\]$/g,'');
  return new Promise<{socket?:Socket;basic?:boolean}>((resolve,reject)=>{
    const req=(secure?https:http).request({
      hostname:proxyHost,port:endpoint.port,method:'CONNECT',path:authority,
      headers:{Host:authority,...(authorization?{'Proxy-Authorization':authorization}:{})},agent:false,
      ...(secure?{rejectUnauthorized:true,servername:net.isIP(proxyHost)?'':proxyHost,
        checkServerIdentity:(_:string,cert:tls.PeerCertificate)=>tls.checkServerIdentity(proxyHost,cert),
        ca:[...tls.getCACertificates('default'),...tls.getCACertificates('system')]}:{})
    });
    req.once('socket',track);
    req.once('error',(e:NodeJS.ErrnoException)=>reject(new Error(
      /CERT|ISSUER|SELF_SIGNED|VERIFY_LEAF/.test(e.code??'')?proxyErrors.cert:proxyErrors.connection)));
    req.once('connect',(res,s,head)=>{
      if(res.statusCode===200){
        if(head.length)s.unshift(head);
        resolve({socket:s});return;
      }
      s.destroy();
      if(res.statusCode===407){
        const challenges=[res.headers['proxy-authenticate']??''].flat();
        resolve({basic:challenges.some(v=>/(?:^|,)\s*Basic(?:\s|,|$)/i.test(v))});return;
      }
      reject(new Error(proxyErrors.connection));
    });
    req.end();
  });
}
export async function upstreamTunnel(endpoint:ProxyEndpoint,d:Destination,creds:Credentials|undefined,track:Track,accepted?:()=>void){
  if(endpoint.scheme!=='socks5'){
    const first=await httpConnect(endpoint,d,track);
    if(first.socket)return first.socket;
    if(!first.basic || !creds)throw new Error(proxyErrors.auth);
    const basic=Buffer.from(creds.username+':'+creds.password).toString('base64');
    const second=await httpConnect(endpoint,d,track,'Basic '+basic);
    if(!second.socket)throw new Error(proxyErrors.auth);
    accepted?.();return second.socket;
  }
  const s=track(net.connect({host:endpoint.host.replace(/^\[|\]$/g,''),port:endpoint.port}));
  await new Promise<void>((resolve,reject)=>{
    function clean(){s.off('connect',connected);s.off('close',failed);s.off('error',failed)}
    function connected(){clean();resolve()}
    function failed(){clean();reject(new Error(proxyErrors.connection))}
    s.once('connect',connected);s.once('close',failed);s.once('error',failed);
    if(s.destroyed)failed();
  });
  const method=creds?2:0;
  s.write(Buffer.from([5,1,method]));
  if(!(await readBytes(s,2)).equals(Buffer.from([5,method])))throw new Error(proxyErrors.auth);
  if(creds){
    const user=Buffer.from(creds.username),password=Buffer.from(creds.password);
    if(!user.length || !password.length || user.length>255 || password.length>255)throw new Error(proxyErrors.auth);
    const auth=Buffer.concat([Buffer.from([1,user.length]),user,Buffer.from([password.length]),password]);
    s.write(auth,()=>auth.fill(0));user.fill(0);password.fill(0);
    if(!(await readBytes(s,2)).equals(Buffer.from([1,0])))throw new Error(proxyErrors.auth);
    accepted?.();
  }
  s.write(Buffer.concat([Buffer.from([5,1,0]),d.address]));
  const reply=await readBytes(s,4);
  if(reply[0]!==5 || reply[1]!==0 || reply[2]!==0)throw new Error(proxyErrors.connection);
  const n=reply[3]===1?4:reply[3]===4?16:reply[3]===3?(await readBytes(s,1))[0]:0;
  if(!n)throw new Error(proxyErrors.connection);
  await readBytes(s,n+2);
  return s;
}
