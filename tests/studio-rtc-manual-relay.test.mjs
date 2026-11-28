import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import vm from 'node:vm';
import {build} from 'esbuild';

async function bundled(entry) {
  const result=await build({entryPoints:[entry],bundle:true,platform:'node',format:'esm',write:false,logLevel:'silent'});
  return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
}
const identity=await bundled('src/shared/identity.ts');
const privacy=await bundled('src/shared/advanced/privacidade.ts');
const extension=await bundled('src/main/client-rects-extension.ts');
const runtime=await bundled('src/shared/rtc-relay-runtime.ts');
const relay={endpoint:'turns:relay.example.com:5349?transport=tcp'};
const manual={version:1,mode:'manual',languages:['fr-FR'],referenceTimeZone:'Europe/Paris',webRTC:'altered'};

test('TURN manual e bloqueio de políticas incompatíveis',()=>{
  assert.deepEqual(identity.validateIdentity({...manual,rtcRelay:relay}).rtcRelay,relay);
  assert.throws(()=>identity.validateIdentity({...manual,rtcRelay:{...relay,credential:'fixture-only'}}),/TURN/);
  for(const webRTC of ['inherit','blocked','default','default_public_interface_only','default_public_and_private_interfaces'])
    assert.throws(()=>identity.validateIdentity({...manual,webRTC,rtcRelay:relay}),/WebRTC Manual/);
  for(const endpoint of ['turn:evil@host:3478?transport=tcp','turn:relay.test:3478?transport=udp','turn:relay.test:65536?transport=tcp','stun:relay.test:3478?transport=tcp'])
    assert.throws(()=>identity.validateIdentity({...manual,rtcRelay:{...relay,endpoint}}),/turn/i);
});

test('TURN copiado do Normal para o Avançado sem misturar perfis',()=>{
  const source=identity.validateIdentity({...manual,clientRectsNoise:true,rtcRelay:relay,macAddress:'02:00:00:12:AB:CD',deviceName:'STUDIO-01'});
  const preset=privacy.validarAjustesPrivacidade({...privacy.AJUSTES_DESLIGADOS,identidadeNormal:source});
  assert.deepEqual(privacy.identidadeDaPredefinicao(preset,false).rtcRelay,relay);
  assert.equal(privacy.identidadeDaPredefinicao(preset,false).deviceName,'STUDIO-01');
  assert.deepEqual(privacy.identidadeDaPredefinicao({...privacy.AJUSTES_DESLIGADOS,rtc:'altered',rtcRelay:relay},false).rtcRelay,relay);
});

test('RTCPeerConnection usa apenas TURN relay, inclusive após setConfiguration',()=>{
  class FakePeer {
    constructor(cfg) {this.cfg=cfg;}
    getConfiguration() {return this.cfg;}
    setConfiguration(cfg) {this.cfg=cfg;}
  }
  const scope={RTCPeerConnection:FakePeer,webkitRTCPeerConnection:FakePeer};scope.globalThis=scope;
  vm.runInNewContext(`(${runtime.installRtcRelay.toString()})(${JSON.stringify(relay)})`,scope);
  const pc=new scope.RTCPeerConnection({iceTransportPolicy:'all',iceServers:[{urls:'stun:test'}]});
  assert.equal(pc.getConfiguration().iceTransportPolicy,'relay');
  assert.equal(pc.getConfiguration().iceServers.length,0);
  pc.setConfiguration({iceServers:[{urls:['stun:test',relay.endpoint],username:'page-user',credential:'fixture-only'}]});
  assert.equal(pc.getConfiguration().iceServers[0].urls,relay.endpoint);
  assert.equal(pc.getConfiguration().iceServers[0].username,'page-user');
  pc.setConfiguration({iceTransportPolicy:'all',iceServers:[{urls:'stun:test'}]});
  assert.equal(pc.getConfiguration().iceTransportPolicy,'relay');
  assert.equal(pc.getConfiguration().iceServers.length,0);
});

test('extensão MAIN-world adiciona/desativa TURN e mantém Client Rects',async()=>{
  const folder=await mkdtemp(join(tmpdir(),'studio-rtc-relay-'));
  try {
    const ext=await extension.prepareClientRectsExtension(folder,true,relay);
    const manifest=JSON.parse(await readFile(join(ext,'manifest.json'),'utf8'));
    assert.equal(manifest.content_scripts.length,1);
    assert.equal(manifest.content_scripts[0].world,'MAIN');
    assert.equal(manifest.content_scripts[0].run_at,'document_start');
    assert.match(await readFile(join(ext,manifest.content_scripts[0].js[0]),'utf8'),/iceTransportPolicy/);
    assert.equal(await extension.prepareClientRectsExtension(folder,false),ext);
    const off=JSON.parse(await readFile(join(ext,'manifest.json'),'utf8'));
    assert.equal(off.content_scripts.length,1);
    assert.doesNotMatch(await readFile(join(ext,manifest.content_scripts[0].js[0]),'utf8'),/iceTransportPolicy/);
  } finally {await rm(folder,{recursive:true,force:true});}
});

test('segredos não entram no perfil, na predefinição ou nas mensagens de erro',()=>{
  const secret='synthetic-turn-sentinel';
  for(const injected of [{...relay,username:secret},{...relay,credential:secret},
    {endpoint:'turn:'+secret+'@relay.test:3478?transport=tcp'}]){
    for(const run of [
      ()=>identity.validateIdentity({...manual,rtcRelay:injected}),
      ()=>privacy.validarAjustesPrivacidade({...privacy.AJUSTES_DESLIGADOS,rtc:'altered',rtcRelay:injected}),
      ()=>privacy.validarAjustesPrivacidade({...privacy.AJUSTES_DESLIGADOS,identidadeNormal:{...manual,rtcRelay:injected}})
    ])assert.throws(run,error=>/WebRTC Manual/.test(error.message) && !error.message.includes(secret));
  }
});

test('TURN/TLS usa os padrões do motor sem aceitar mudança de host, porta ou transporte',()=>{
  const implicit={endpoint:'turns:relay.example.com'};
  const saved=identity.validateIdentity({...manual,rtcRelay:implicit}).rtcRelay;
  assert.deepEqual(saved,relay);
  assert.throws(()=>identity.validateIdentity({...manual,rtcRelay:{endpoint:'turn:relay.example.com'}}));
  assert.throws(()=>identity.validateIdentity({...manual,rtcRelay:{endpoint:'turns:relay.example.com?transport=udp'}}));
  class Peer {constructor(config){this.config=config;}}
  const scope={RTCPeerConnection:Peer};
  vm.runInNewContext('('+runtime.installRtcRelay.toString()+')('+JSON.stringify(saved)+')',scope);
  for(const urls of ['turns:relay.example.com','turns:relay.example.com:5349','turns:RELAY.example.com?transport=tcp']){
    const pc=new scope.RTCPeerConnection({iceServers:[{urls,username:'peer',credential:'session'}]});
    assert.equal(pc.config.iceServers[0].urls,saved.endpoint);
    assert.equal(pc.config.iceServers[0].username,'peer');
  }
  for(const urls of ['turn:relay.example.com:5349?transport=tcp','turns:relay.example.com:5350','turns:relay.example.com?transport=udp','turns:other.example.com']){
    const pc=new scope.RTCPeerConnection({iceServers:[{urls}]});
    assert.equal(pc.config.iceServers.length,0);
    assert.equal(pc.config.iceTransportPolicy,'relay');
  }
});
