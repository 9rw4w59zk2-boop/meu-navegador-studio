import {destination,resolveRouteHost} from './route-dns';
import net,{type Socket} from 'node:net';
import {execFile} from 'node:child_process';
import {join} from 'node:path';
import {once} from 'node:events';
import {promisify} from 'node:util';
import type {BrowserContext} from 'playwright-core';
import type {Credentials} from './proxy-credentials';
import type {ProxyEndpoint} from '../shared/proxy';
import {proxyErrors,readBytes,readDestination,upstreamTunnel} from './proxy-tunnel';
import {portIsProtected} from '../shared/port-protection';

const run=promisify(execFile);
/**
 * A rota sem proxy conecta diretamente por TCP, mas continua aplicando as
 * portas proibidas antes de abrir o socket. Não inspeciona tráfego UDP.
 */
export async function directTunnel(target:{host:string;port:number},track:(socket:Socket)=>Socket):Promise<Socket>{
  const socket=track(net.connect({host:target.host.replace(/^\[|\]$/g,''),port:target.port}));
  return await new Promise<Socket>((resolve,reject)=>{
    const timer=setTimeout(()=>{socket.destroy();failed()},7500);
    function clean(){clearTimeout(timer);socket.off('connect',connected);socket.off('close',failed);socket.off('error',failed)}
    function connected(){clean();resolve(socket)}
    function failed(){clean();reject(new Error(proxyErrors.connection))}
    socket.once('connect',connected);socket.once('close',failed);socket.once('error',failed);
    if(socket.destroyed)failed();
  });
}

let pendingTable:Promise<string>|undefined;
async function socketOwner(from:number,to:number){
  pendingTable??=run(join(process.env.SystemRoot!,'System32','netstat.exe'),['-ano','-p','tcp'],
    {windowsHide:true,timeout:3000,maxBuffer:8*1024*1024}).then(r=>r.stdout).finally(()=>{pendingTable=undefined});
  const line=(await pendingTable).split(/\r?\n/).map(s=>s.trim().split(/\s+/))
    .find(f=>f[0]==='TCP' && f[1]==='127.0.0.1:'+from && f[2]==='127.0.0.1:'+to);
  return line?Number(line.at(-1)):null;
}

// Return only the Windows client PID of an exact loopback socket pair.
export async function loopbackClient(socket:Socket){
  if(socket.remoteAddress!=='127.0.0.1'||socket.localAddress!=='127.0.0.1'||!socket.remotePort||!socket.localPort)return null;
  return await socketOwner(socket.remotePort,socket.localPort)??await socketOwner(socket.remotePort,socket.localPort);
}

export async function profileProxyBridge(endpoint:ProxyEndpoint|undefined,creds:Credentials|undefined,onError:(reason:string)=>void,dns?:string,protectedPorts?:readonly number[]){
  const sockets=new Set<Socket>();
  let closed=false,reason='',denied=false,verified=false;
  let authenticated=false;
  let first:Promise<void>|undefined;
  const owners=new Set<()=>Promise<number[]>>();
  function report(message:string){
    if(!closed && reason!==message){reason=message;onError(message)}
  }
  async function serve(client:Socket){
    const local=new Set<Socket>();
    const track=(s:Socket)=>{
      local.add(s);sockets.add(s);s.on('error',()=>s.destroy());
      s.once('close',()=>{local.delete(s);sockets.delete(s)});
      if(closed || client.destroyed)s.destroy();
      return s;
    };
    track(client);
    const controller=new AbortController();
    client.once('close',()=>{controller.abort();for(const s of local)s.destroy()});
    let permitted=false;
    const timer=setTimeout(()=>{if(permitted)report(proxyErrors.timeout);client.destroy()},8500);
    try{
      const greeting=await readBytes(client,2);
      if(greeting[0]!==5 || !(await readBytes(client,greeting[1])).includes(0))return client.destroy();
      if(!owners.size || !client.remotePort || !client.localPort)return client.destroy();
      const pid=await loopbackClient(client);
      const authorized=await Promise.all([...owners].map(async lookup=>
        (await lookup().catch(():number[]=>[])).includes(pid??-1) && owners.has(lookup)));
      if(!pid || !authorized.includes(true) || closed)return client.destroy();
      permitted=true;
      client.write(Buffer.from([5,0]));
      const req=await readBytes(client,4);
      if(req[0]!==5 || req[1]!==1 || req[2]!==0)return client.destroy();
      const dest=await readDestination(client,req[3]);
      if(portIsProtected(dest.port,protectedPorts)){
        // SOCKS5: 'connection not allowed by ruleset'. Não conecta ao destino.
        client.end(Buffer.from([5,2,0,1,0,0,0,0,0,0]));
        return;
      }
      // Serialize the first challenge so parallel startup requests cannot
      // repeatedly submit an unverified credential after a rejection.
      while(first)await first;
      if(denied || closed || client.destroyed)return client.destroy();
      let release:(()=>void)|undefined;
      if(!verified)first=new Promise<void>(resolve=>{release=resolve});
      let back:Socket;
      try{
        const target=dns?destination(await resolveRouteHost(dns,dest.host,endpoint,creds,controller.signal),dest.port):dest;
        if(closed || client.destroyed)throw Error(proxyErrors.connection);
        back=endpoint ? await upstreamTunnel(endpoint,target,creds,track,()=>{authenticated=true;}) : await directTunnel(target,track);
        verified=true;
      }catch(e){
        if(e instanceof Error && e.message===proxyErrors.auth)denied=true;
        throw e;
      }finally{if(release){first=undefined;release()}}
      if(client.destroyed || closed){back.destroy();return}
      clearTimeout(timer);
      if(reason && !denied)report('');
      client.write(Buffer.from([5,0,0,1,0,0,0,0,0,0]));
      back.once('close',()=>client.destroy());
      client.pipe(back).pipe(client);
    }catch(e){
      if(permitted && !client.destroyed){
        const message=e instanceof Error && Object.values(proxyErrors).includes(e.message)?e.message:proxyErrors.connection;
        report(message);
      }
      client.destroy();
    }finally{clearTimeout(timer)}
  }
  const server=net.createServer(s=>{void serve(s)});
  server.listen({host:'127.0.0.1',port:0,exclusive:true});
  await once(server,'listening');
  const addr=server.address() as net.AddressInfo;
  const stop=()=>{
    if(closed)return;
    closed=true;owners.clear();server.close();
    for(const s of sockets)s.destroy();
  };
  server.on('error',()=>{report(proxyErrors.local);stop()});
  return {port:addr.port,stop,get authenticated(){return authenticated;},get error(){return closed?proxyErrors.local:reason},
    attachNative(current:()=>Promise<number[]>){owners.add(current);},
    async attach(context:BrowserContext){
      const session=await context.browser()!.newBrowserCDPSession();
      const current=async()=>{
        const {processInfo}=await session.send('SystemInfo.getProcessInfo');
        return processInfo.filter(p=>p.type==='browser'||p.type==='network.mojom.NetworkService').map(p=>p.id);
      };
      owners.add(current);
      context.once('close',()=>owners.delete(current));
    }};
}
export type ProfileBridge=Awaited<ReturnType<typeof profileProxyBridge>>;
