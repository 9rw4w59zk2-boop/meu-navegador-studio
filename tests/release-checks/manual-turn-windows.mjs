import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {forwardSyntheticPage,isolatedStudio} from './isolated-studio.mjs';
import {socksFixture} from './socks5-fixture.mjs';

// Browser side. Never return credentials, candidate addresses or SDP.
async function probe() {
  const {server,off}=await (await fetch('/session'+location.search,{cache:'no-store'})).json();
  const pc=new RTCPeerConnection({iceServers:[{urls:'stun:unused.invalid'}]});
  const initial=pc.getConfiguration();
  const types=[];
  try{
    if(!off){
      pc.setConfiguration({iceTransportPolicy:'all',iceServers:[{urls:'stun:unused.invalid'},server]});
      const complete=new Promise(resolve=>{pc.onicecandidate=e=>{if(e.candidate)types.push(e.candidate.type);else resolve();};});
      pc.createDataChannel('qa');
      await pc.setLocalDescription(await pc.createOffer());
      await Promise.race([complete,new Promise(resolve=>setTimeout(resolve,10000))]);
    }
    const actual=pc.getConfiguration();
    await fetch('/result'+location.search,{method:'POST',body:JSON.stringify({initial:initial.iceTransportPolicy,
      initialServers:initial.iceServers.length,policy:actual.iceTransportPolicy,serverCount:actual.iceServers.length,types})});
  }finally{pc.close();}
}

const credential=randomBytes(32).toString('hex');
const relay=spawn(process.env.STUDIO_QA_RTC_LAB??'dist/rtc-lab.exe',[],{windowsHide:true,stdio:['pipe','pipe','ignore']});
const exited=once(relay,'exit');
const lines=createInterface({input:relay.stdout});const allocations=[];
const ready=once(lines,'line');relay.stdin.write(credential+'\n');
let server,socks;
try{
  const [first]=await Promise.race([ready,exited.then(()=>{throw Error('TURN não iniciou');}),delay(8000,null,{ref:false}).then(()=>{throw Error('TURN não respondeu');})]);
  const port=JSON.parse(first).ports.tcp4;
  lines.on('line',s=>{const e=JSON.parse(s);if(e.kind.startsWith('allocation-'))allocations.push(e.from);});
  const received=new Map(),scenarios=new Map();
  server=createServer(async(req,res)=>{
    const url=new URL(req.url,'http://localhost');const key=url.searchParams.get('id'), cfg=scenarios.get(key);
    if(!cfg){res.writeHead(404).end();return;}
    res.setHeader('Cache-Control','no-store');
    if(url.pathname==='/session'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({off:cfg.off,server:{urls:cfg.endpoint,username:'profile',credential}}));}
    else if(url.pathname==='/result'){let data='';for await(const b of req)data+=b;received.set(key,JSON.parse(data));res.end();}
    else {res.setHeader('Content-Type','text/html');res.end('<script>('+probe.toString()+')()</script>');}
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');const pagePort=server.address().port;
  socks=await socksFixture({turnPort:port,pagePort});
  const failures=[];
  await isolatedStudio(process.argv[2]??'--source',async({open,close})=>{
    let {page,catalog}=await open();
    const profiles=(advanced,op,...args)=>page.evaluate(([advanced,op,args])=>window.desktop[advanced?'advancedProfiles':'profiles'][op](...args),[advanced,op,args]);
    const adv=(op,...args)=>page.evaluate(([op,args])=>window.desktop.advanced.call(op,args),[op,args]);
    await adv('salvarConfig',{usarListaDeProxies:false,testarProxyAntes:false,conferirIp:false,reabrirSeCair:false,limparRamAuto:false});
    const [engine]=JSON.parse(await readFile('resources/engine-packages/bundled.json','utf8'));
    const ids=new Map();
    for(const off of [false,true]){
      if(off){for(const [key,id] of ids)await profiles(key.startsWith('advanced'),'setIdentity',id,{version:1,mode:'automatic'});await close();({page,catalog}=await open());
        const restored=await adv('listarPerfis');
        for(const [key,id] of ids)if(key.startsWith('advanced'))assert.ok(restored.some(p=>p.id===id));
      }
      for(const advanced of (process.argv.includes('--advanced-only')?[true]:[false,true]))for(const proxy of [false,true]){
        const key=(advanced?'advanced':'normal')+'-'+(proxy?'socks':'direct');
        const tag=key+(off?'-off':'-on');
        const endpoint='turn:'+(proxy?'turn-qa.invalid':'127.0.0.1')+':'+port+'?transport=tcp';
        scenarios.set(key,{endpoint,off});received.delete(key);
        const url='http://'+(proxy?'page-qa.invalid':'127.0.0.1')+':'+pagePort+'/?id='+key;
        const identity={version:1,mode:'manual',languages:[],webRTC:'altered',referenceTimeZone:null,rtcRelay:{endpoint}};
        let id=ids.get(key);
        try{
          if(!id){
            if(advanced){
              const preset={canvas:'off',audio:'off',webglImage:'off',webglMetadata:'off',fontes:'off',graficos:'off',hardware:'off',identidadeNormal:identity};
              const params={etiqueta:'QA',privacidade:'personalizada',ajustesPrivacidade:preset,quantidade:1,nomeBase:key,comecarDe:1,modoProxy:proxy?'lista':'nenhum',listaProxies:'socks5://127.0.0.1:'+socks.plainPort,tipoProxy:'socks5',sistema:'windows',site:url,abrirAoCriar:false};
              assert.equal((await adv('criarEmMassa',params)).criados,1);
              id=(await adv('listarPerfis')).find(p=>p.nome.startsWith(key)).id;
            }else{
              id=await profiles(false,'create',{name:key,group:'QA',engine:'privacy160',home:''});
              if(proxy)await profiles(false,'setProxy',id,{scheme:'socks5',host:'127.0.0.1',port:socks.plainPort},'none');
            }
            ids.set(key,id);if(!advanced)await profiles(false,'setIdentity',id,identity);
            assert.deepEqual((await profiles(advanced,'getIdentity',id)).rtcRelay,{endpoint});
          }
          const mark=allocations.length;
          if(advanced){await adv('definirSite',id,url);await adv('abrirPerfis',[id]);}
          else{await profiles(false,'openNormal',id);await forwardSyntheticPage(join(catalog,'managed-engines',engine,'chrome.exe'),join(catalog,'chromium160-profiles',id),url);}
          const end=Date.now()+40000;
          while(!received.has(key)&&Date.now()<end)await delay(150);
          const r=received.get(key);assert.ok(r,'página não confirmou');
          const origin=allocations.slice(mark);
          console.log(tag,JSON.stringify(r),'alocações',origin.length,'via SOCKS',origin.some(s=>s.startsWith('127.0.0.4:')));
          if(off){assert.equal(r.initial,'all');assert.equal(r.initialServers,1);}
          else{assert.equal(r.initial,'relay');assert.equal(r.initialServers,0);assert.equal(r.policy,'relay');assert.equal(r.serverCount,1);assert.ok(r.types.length>0&&r.types.every(t=>t==='relay'),'nenhum candidato relay exclusivo');assert.ok(origin.length>0);assert.equal(origin.every(s=>s.startsWith('127.0.0.4:')),proxy);}
        }catch(e){failures.push(tag);console.log(tag,'FALHOU',String(e.message).replace(/[^\n]*credential[^\n]*/gi,'[omitido]').slice(0,220));}
        finally{if(advanced)await adv('encerrarTodos');else if(id)await profiles(false,'close',id);}
      }
    }
  });
  assert.deepEqual(failures,[]);
}finally{await socks?.close();server?.closeAllConnections();server?.close();relay.stdin.end();await exited;}
