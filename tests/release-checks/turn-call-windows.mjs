// One Normal Chromium and one Advanced Chromium exchange synthetic video via TURN.
// All listeners, trust records, signaling and profiles belong to this test.
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {createHash,randomBytes,X509Certificate} from 'node:crypto';
import {once} from 'node:events';
import {mkdir,readFile} from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as delay} from 'node:timers/promises';
import {forwardSyntheticPage,isolatedStudio} from './isolated-studio.mjs';

async function call(){
  const api=(method,data)=>fetch(location.pathname+'/'+method,{method:data?'POST':'GET',cache:'no-store',body:data?JSON.stringify(data):undefined});
  let phase='setup',pc,track,paint;
  try{
    const config=await (await api('config')).json();
    pc=new RTCPeerConnection({iceServers:[config.server]});
    const canvas=document.createElement('canvas');
    canvas.width=96;canvas.height=64;
    const ctx=canvas.getContext('2d');let seq=0;
    function draw(){ctx.fillStyle=++seq%2?'blue':'lime';ctx.fillRect(0,0,96,64);}
    draw();paint=setInterval(draw,100);
    track=canvas.captureStream(10).getVideoTracks()[0];pc.addTrack(track);
    const types=[];
    const gathering=new Promise(resolve=>{pc.onicecandidate=e=>{if(e.candidate)types.push(e.candidate.type);else resolve();};});
    const receive=async()=>{
      while(true){const r=await api('receive');if(r.status===200)return r.json();await new Promise(r=>setTimeout(r,120));}
    };
    if(!config.offer&&!config.untrusted){phase='await-offer';await pc.setRemoteDescription(await receive());}
    phase='gather';
    await pc.setLocalDescription(config.offer||config.untrusted?await pc.createOffer():await pc.createAnswer());
    await Promise.race([gathering,new Promise(r=>setTimeout(r,7000))]);
    if(config.untrusted){await api('result',{types,state:pc.iceGatheringState,policy:pc.getConfiguration().iceTransportPolicy});return;}
    await api('send',pc.localDescription);
    if(config.offer){phase='await-answer';await pc.setRemoteDescription(await receive());}
    phase='video';
    let sent=0,decoded=0,pair;
    for(let i=0;i<90;i++){
      const stats=await pc.getStats();
      for(const r of stats.values()){
        if(r.type==='inbound-rtp'&&r.kind==='video')decoded=r.framesDecoded??0;
        if(r.type==='outbound-rtp'&&r.kind==='video')sent=r.framesEncoded??0;
        if(r.type==='transport'&&r.selectedCandidatePairId)pair=stats.get(r.selectedCandidatePairId);
      }
      if(sent>=3&&decoded>=3&&pair){
        const local=stats.get(pair.localCandidateId),remote=stats.get(pair.remoteCandidateId);
        const devices=await navigator.mediaDevices.enumerateDevices();
        await api('result',{sent,decoded,types,local:local.candidateType,remote:remote.candidateType,
          matchesAllocation:config.expected===local.address,protocol:local.relayProtocol??null,
          macProperty:'macAddress' in navigator,nameProperty:'deviceName' in navigator,
          mediaEntries:devices.length,mediaNamesVisible:devices.filter(d=>d.label).length});
        // Keep sending until the harness has reports from both peers.
        return;
      }
      await new Promise(r=>setTimeout(r,200));
    }
    await api('result',{failure:phase,state:pc.connectionState,types,sent,decoded});
  }catch{await api('result',{failure:phase});}
  finally{if(pc?.connectionState!=='connected'){clearInterval(paint);track?.stop();pc?.close();}}
}

async function listen(server){server.listen(0,'127.0.0.1');await once(server,'listening');return server.address().port;}
const certPem=execFileSync(process.env.STUDIO_QA_OPENSSL??join(process.env.ProgramFiles,'Git','usr','bin','openssl.exe'),
  ['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=Studio QA','-addext','subjectAltName=IP:127.0.0.1','-addext','basicConstraints=critical,CA:FALSE','-addext','extendedKeyUsage=serverAuth','-keyout','-'],
  {encoding:'utf8',stdio:['ignore','pipe','ignore']});
const cert=certPem.slice(certPem.indexOf('-----BEGIN CERTIFICATE'));
const der=new X509Certificate(cert).raw;
async function trustTestLeaf(folder){
  await mkdir(folder,{recursive:true});
  const db=new DatabaseSync(join(folder,'ServerCertificate'));
  try{
    db.exec('CREATE TABLE IF NOT EXISTS certificates(sha256hash_hex TEXT PRIMARY KEY,der_cert BLOB NOT NULL,trust_settings BLOB NOT NULL)');
    // CertificateMetadata.trust.trust_type = TRUSTED. Trust only this self-signed leaf.
    db.prepare('INSERT INTO certificates VALUES (?,?,?)').run(createHash('sha256').update(der).digest('hex'),der,Buffer.from([10,2,8,3]));
    db.exec("CREATE TABLE IF NOT EXISTS meta(key LONGVARCHAR NOT NULL UNIQUE PRIMARY KEY,value LONGVARCHAR); INSERT OR IGNORE INTO meta VALUES ('version','1'),('last_compatible_version','1')");
  }finally{db.close();}
}
const credential=randomBytes(32).toString('hex');
const relay=spawn(process.env.STUDIO_QA_RTC_LAB??'dist/rtc-lab.exe',[],{windowsHide:true,stdio:['pipe','pipe','ignore']});
const exited=once(relay,'exit');
const lines=createInterface({input:relay.stdout});
const ready=once(lines,'line'); relay.stdin.write(credential+'\n');
const keys=[randomBytes(16).toString('hex'),randomBytes(16).toString('hex')];
const users=['profile','peer'], results=[], signals=[],allocations=new Map();
const sockets=new Set();let httpsTurn,pages,tlsCount=0;
const untrusted=process.argv.includes('--untrusted');
const plain=process.argv.includes('--tcp');
assert.ok(!untrusted||!plain);
let tlsErrors=0;
try{
  const [first]=await Promise.race([ready,exited.then(()=>{throw Error('TURN indisponível');}),delay(8000,null,{ref:false}).then(()=>{throw Error('TURN sem resposta');})]);
  const tcp=JSON.parse(first).ports.tcp4;
  lines.on('line',line=>{const e=JSON.parse(line);if(e.kind.startsWith('allocation-'))allocations.set(e.role,e.relay.split(':')[0]);});
  httpsTurn=tls.createServer({key:certPem,cert,minVersion:'TLSv1.2'},client=>{
    tlsCount++;const upstream=net.connect(tcp,'127.0.0.1');
    sockets.add(client);sockets.add(upstream);
    for(const [a,b] of [[client,upstream],[upstream,client]]){a.on('error',()=>b.destroy());a.on('close',()=>{sockets.delete(a);b.destroy();});}
    client.pipe(upstream).pipe(client);
  });
  httpsTurn.on('tlsClientError',()=>{tlsErrors++;});
  const tlsPort=await listen(httpsTurn);
  const endpoint=(plain?'turn:127.0.0.1:'+tcp:'turns:127.0.0.1:'+tlsPort)+'?transport=tcp';
  pages=http.createServer(async(req,res)=>{
    const [,token,action]=req.url.split('/'),i=keys.indexOf(token);
    res.setHeader('Cache-Control','no-store');
    if(i<0){res.writeHead(404).end();return;}
    if(!action){res.setHeader('Content-Type','text/html');res.end('<script>('+call.toString()+')()</script>');return;}
    if(action==='config'){res.end(JSON.stringify({offer:i===0,untrusted,expected:'127.0.0.1',server:{urls:plain?endpoint:endpoint.split('?')[0],username:users[i],credential}}));return;}
    if(action==='receive'){if(!signals[1-i])res.writeHead(204);res.end(JSON.stringify(signals[1-i]));return;}
    if(req.method==='POST'&&(action==='send'||action==='result')){
      let s='';for await(const b of req){s+=b;if(s.length>64000){res.writeHead(413).end();return;}}
      const data=JSON.parse(s);if(action==='send')signals[i]=data;else results[i]=data;
      res.end();return;
    }
    res.writeHead(404).end();
  });
  const pagePort=await listen(pages);
  await isolatedStudio('--source',async({open,close})=>{
    let {page,catalog}=await open();
    const profile=(advanced,op,...args)=>page.evaluate(([a,k,p])=>window.desktop[a?'advancedProfiles':'profiles'][k](...p),[advanced,op,args]);
    const adv=(op,...args)=>page.evaluate(([k,p])=>window.desktop.advanced.call(k,p),[op,args]);
    const normal=await profile(false,'create',{name:'RTC origem',home:'',group:'QA',engine:'privacy160'});
    const identity={version:1,mode:'manual',languages:[],webRTC:'altered',referenceTimeZone:null,rtcRelay:{endpoint},deviceName:'RTC-QA',macAddress:'02:00:00:00:00:01'};
    await profile(false,'setIdentity',normal,identity);
    const saved=await profile(false,'getIdentity',normal);
    const preset={canvas:'off',audio:'off',webglImage:'off',webglMetadata:'off',fontes:'off',graficos:'off',hardware:'off',identidadeNormal:saved};
    const url=i=>'http://127.0.0.1:'+pagePort+'/'+keys[i];
    await adv('salvarConfig',{usarListaDeProxies:false,testarProxyAntes:false,conferirIp:false,reabrirSeCair:false,limparRamAuto:false});
    assert.equal((await adv('criarEmMassa',{quantidade:1,nomeBase:'RTC destino',comecarDe:1,modoProxy:'nenhum',tipoProxy:'http',sistema:'windows',etiqueta:'QA',privacidade:'personalizada',ajustesPrivacidade:preset,site:url(1),abrirAoCriar:false})).criados,1);
    const [{id:advanced}]=await adv('listarPerfis');
    await close();
    const folders=[join(catalog,'chromium160-profiles',normal),join(catalog,'workspaces','advanced','chromium160-profiles',advanced)];
    if(!plain&&!untrusted)for(const folder of folders)await trustTestLeaf(join(folder,'Default'));
    ({page}=await open());await adv('listarPerfis');
    assert.deepEqual(await profile(false,'getIdentity',normal),saved);
    assert.deepEqual(await profile(true,'getIdentity',advanced),saved);
    const [engine]=JSON.parse(await readFile('resources/engine-packages/bundled.json','utf8'));
    try{
      await profile(false,'openNormal',normal);
      await forwardSyntheticPage(join(catalog,'managed-engines',engine,'chrome.exe'),folders[0],url(0));
      await adv('abrirPerfis',[advanced]);
      for(let i=0;i<200&&!(results[0]&&results[1]);i++)await delay(250);
      for(let i=0;i<2;i++){
        const r=results[i];console.log(users[i],r??'sem leitura','TLS',tlsCount,'alocação confirmada',allocations.has(users[i]));
        if(untrusted){
          assert.equal(r?.policy,'relay');assert.equal(r.state,'complete');assert.deepEqual(r.types,[]);
          continue;
        }
        if(!plain)assert.equal(r?.protocol,'tls');
        assert.ok(r&&!r.failure&&r.sent>=3&&r.decoded>=3);
        assert.ok(r.types.length&&r.types.every(t=>t==='relay'));
        assert.equal(r.local,'relay');assert.equal(r.remote,'relay');assert.ok(r.matchesAllocation);
        assert.equal(allocations.get(users[i]),'127.0.0.1');
        assert.equal(r.macProperty,false);assert.equal(r.nameProperty,false);
      }
      if(untrusted){assert.ok(tlsErrors>=2);assert.equal(tlsCount,0);assert.equal(allocations.size,0);}
      else if(!plain)assert.ok(tlsCount>=2);
    }finally{await adv('encerrarTodos');await profile(false,'close',normal);}
  });
}finally{pages?.closeAllConnections();pages?.close();for(const s of sockets)s.destroy();httpsTurn?.close();relay.stdin.end();await exited;}
