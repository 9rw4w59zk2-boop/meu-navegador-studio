import net from 'node:net';
import http from 'node:http';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';

async function bytes(socket, count) {
  while (true) {
    const chunk=socket.read(count);
    if(chunk) return chunk;
    if(socket.destroyed || socket.readableEnded) throw Error('Conexão encerrada');
    await new Promise((resolve,reject)=>{
      const clean=()=>{socket.off('readable',read);socket.off('close',end);socket.off('end',end);};
      const read=()=>{clean();resolve();};
      const end=()=>{clean();reject(Error('Conexão encerrada'));};
      socket.once('readable',read);socket.once('end',end);socket.once('close',end);
    });
  }
}

// Only these loopback services are reachable, even if Chromium requests another origin.
export async function socksFixture(rtcLab) {
  const exits=['127.0.0.2','127.0.0.3','127.0.0.4'];
  const user='qa',passwords=[randomUUID()+'@:%',randomUUID()+'@:%'];
  const receipts=[],lookups=[],sockets=new Set(),servers=[];
  const track=s=>{sockets.add(s);s.on('error',()=>s.destroy());s.once('close',()=>sockets.delete(s));return s;};
  const listen=async s=>{servers.push(s);s.listen(0,'127.0.0.1');await once(s,'listening');return s.address().port;};
  const probes=[],targetAttempts=[];
  const secondPort=await listen(http.createServer((_req,res)=>res.end('ok')));
  const observer=http.createServer((req,res)=>{
    const url=new URL(req.url,'http://observer.invalid');
    if(url.pathname.startsWith('/confirmed/')) receipts.push({tag:url.pathname.slice(11),exit:exits.indexOf(req.socket.remoteAddress)});
    res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Cache-Control','no-store');
    const tag=/^\/page\/([a-z0-9-]+)$/.exec(url.pathname)?.[1];
    if(url.pathname==='/probe-result'){
      probes.push({tag:url.searchParams.get('tag'),reachable:url.searchParams.get('reachable')==='true',rtc:url.searchParams.get('rtc'),udp:url.searchParams.get('udp')});
      res.end('OK');return;
    }
    if(tag?.startsWith('policy-')){
      res.end('<script>(async()=>{let reachable=false,rtc="error",udp=0;try{await fetch("http://"+location.hostname+":'+secondPort+'/target",{mode:"no-cors",cache:"no-store",signal:AbortSignal.timeout(5000)});reachable=true}catch{}try{const pc=new RTCPeerConnection();pc.createDataChannel("qa");const done=new Promise(resolve=>{pc.onicecandidate=e=>{if(!e.candidate)resolve();else if(e.candidate.protocol==="udp")udp++}});await pc.setLocalDescription(await pc.createOffer());await Promise.race([done,new Promise(r=>setTimeout(r,3000))]);rtc=pc.iceGatheringState;pc.close()}catch{}await fetch("/probe-result?tag='+tag+'&reachable="+reachable+"&rtc="+rtc+"&udp="+udp)})()</script>');
      return;
    }
    res.end(tag?'<!doctype html><title>QA</title><script>fetch("/confirmed/'+tag+'")</script>':'OK');
  });
  observer.on('connection',track);
  const port=await listen(observer);
  async function gateway(client,auth) {
    track(client);let upstream;
    try{
      const [v,n]=await bytes(client,2),methods=await bytes(client,n),method=auth?2:0;
      if(v!==5||!methods.includes(method)){client.end(Buffer.from([5,255]));return;}
      client.write(Buffer.from([5,method]));let slot=2;
      if(auth){
        const [version,length]=await bytes(client,2),u=await bytes(client,length);
        const [pl]=await bytes(client,1),pwd=await bytes(client,pl);slot=passwords.indexOf(pwd.toString());
        if(version!==1||u.toString()!==user||slot<0){client.end(Buffer.from([1,1]));return;}
        client.write(Buffer.from([1,0]));
      }
      const [ver,cmd,rsv,type]=await bytes(client,4);
      if(ver!==5||cmd!==1||rsv!==0||type!==3)throw Error('Destino fora do ensaio');
      const [len]=await bytes(client,1),name=(await bytes(client,len)).toString();
      const dst=(await bytes(client,2)).readUInt16BE();
      if(name==='observer.invalid' && dst===secondPort)targetAttempts.push(slot);
      const rtcTarget=rtcLab && ((name==='turn-qa.invalid' && dst===rtcLab.turnPort) ||
                                 (name==='page-qa.invalid' && dst===rtcLab.pagePort));
      if(!rtcTarget && (name!=='observer.invalid'||(dst!==port && dst!==secondPort)))throw Error('Destino fora do ensaio');
      lookups.push(slot);
      upstream=track(net.connect({host:'127.0.0.1',port:dst,localAddress:exits[slot]}));await once(upstream,'connect');
      client.write(Buffer.from([5,0,0,1,0,0,0,0,0,0]));
      client.once('close',()=>upstream.destroy());upstream.once('close',()=>client.destroy());
      client.pipe(upstream).pipe(client);
    }catch{upstream?.destroy();client.destroy();}
  }
  const authPort=await listen(net.createServer(c=>void gateway(c,true)));
  const plainPort=await listen(net.createServer(c=>void gateway(c,false)));
  return {secondPort,probes,targetAttempts,user,passwords,authPort,plainPort,receipts,lookups,
    url:(tag,direct=false)=>'http://'+(direct?'127.0.0.1':'observer.invalid')+':'+port+'/page/'+tag,
    async close(){for(const s of sockets)s.destroy();await Promise.all(servers.map(s=>new Promise(done=>s.close(done))));}};
}
