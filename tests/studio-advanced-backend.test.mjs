import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {WebSocketServer} from 'ws';

const root=process.cwd(),require=createRequire(import.meta.url);await fs.mkdir(path.join(root,'test-results'),{recursive:true});const temp=await fs.mkdtemp(path.join(root,'test-results/advanced-backend-'));
after(()=>fs.rm(temp,{recursive:true,force:true}));
async function load(entry,plugins=[]){const out=path.join(temp,path.basename(entry).replace(/\.ts$/,'.cjs'));await build({entryPoints:[path.join(root,entry)],outfile:out,bundle:true,platform:'node',format:'cjs',packages:'external',logLevel:'silent',plugins});return require(out);}
const secure=await load('src/main/advanced/secure-channel.ts');
const network=await load('src/main/advanced/rede.ts');
const validation=await load('src/main/advanced/validation.ts');
const comfy=await load('src/main/advanced/ia/comfy.ts');
const flows=await load('src/main/advanced/ia/fluxos.ts');
const deadline=async(predicate,ms=5000)=>{const start=Date.now();while(!predicate()){if(Date.now()-start>ms)throw Error('condition timed out');await new Promise(r=>setTimeout(r,10));}};

test('paired control requires bilateral fresh nonces, correct secret, order, direction and authentic ciphertext',()=>{
 const code=secure.newPairingCode(),a=secure.newChallenge(),b=secure.newChallenge(),transcript=a+'.'+b;
 assert.equal(code.length,32);assert.throws(()=>secure.normalizePairingCode('123456'));
 const client=new secure.SecureChannel(code,transcript,'client'),server=new secure.SecureChannel(code,transcript,'server');
 const hello=client.seal({t:'hello',id:'synthetic-client'});assert.deepEqual(server.open(hello),{t:'hello',id:'synthetic-client'});
 assert.throws(()=>server.open(hello),'replayed packet');
 const welcome=server.seal({t:'welcome',id:'synthetic-server'});assert.deepEqual(client.open(welcome),{t:'welcome',id:'synthetic-server'});
 const reusedServerChallenge=new secure.SecureChannel(code,a+'.'+secure.newChallenge(),'client');assert.throws(()=>reusedServerChallenge.open(welcome),'replayed full handshake with old server nonce');
 const wrongPeer=new secure.SecureChannel(secure.newPairingCode(),transcript,'server');assert.throws(()=>wrongPeer.open(hello));
 const reflected=new secure.SecureChannel(code,transcript,'client');assert.throws(()=>reflected.open(hello));
 const fresh=new secure.SecureChannel(code,transcript,'server');const altered=JSON.parse(hello);altered.data=Buffer.from('tampered').toString('base64');assert.throws(()=>fresh.open(JSON.stringify(altered)));
 const downgrade={...JSON.parse(hello),protocol:'studio-advanced/0'};assert.throws(()=>fresh.open(JSON.stringify(downgrade)));
 assert.throws(()=>new secure.SecureChannel(code,a,'server'),'one-sided nonce forbidden');
 assert.throws(()=>client.seal({text:'x'.repeat(secure.MAX_PACKET_BYTES)}));
});

test('two loopback Studio peers authenticate, transport allowed calls/events and reject a wrong pairing code',async()=>{
 const code=secure.newPairingCode(),events=[],calls=[];
 const noop=()=>undefined;
 const server=new network.Rede({versao:'0.4.0-test',edicao:'completa',port:0,bindAddress:'127.0.0.1',discovery:false,executar:async(name,args)=>{calls.push([name,args]);return {name,value:args[0]};},aoMudarStatus:noop,aoEvento:noop,log:noop});
 let client,wrong;
 try{
  server.aplicar({papel:'secundario',endereco:'',codigo:'',meuCodigo:code});await deadline(()=>!!server.listeningPort);
  client=new network.Rede({versao:'0.4.0-test',edicao:'completa',port:server.listeningPort,discovery:false,executar:async()=>null,aoMudarStatus:noop,aoEvento:(...args)=>events.push(args),log:noop});
  client.aplicar({papel:'principal',endereco:'127.0.0.1',codigo:code,meuCodigo:''});await deadline(()=>client.conectado);
  assert.deepEqual(await client.chamar('hardwareLocal',['synthetic-only']),{name:'hardwareLocal',value:'synthetic-only'});
  server.transmitir('estado',{synthetic:true});await deadline(()=>events.length===1);assert.deepEqual(events[0],['estado',{synthetic:true}]);
  const big='x'.repeat(600000);assert.equal((await client.chamar('hardwareLocal',[big])).value,big,'authenticated multipart response');
  wrong=new network.Rede({versao:'0.4.0-test',edicao:'completa',port:server.listeningPort,discovery:false,executar:async()=>null,aoMudarStatus:noop,aoEvento:noop,log:noop});
  wrong.aplicar({papel:'principal',endereco:'127.0.0.1',codigo:secure.newPairingCode(),meuCodigo:''});await deadline(()=>!!wrong.status.erro);
  assert.equal(wrong.conectado,false);assert.equal(calls.length,2);
  await assert.rejects(client.chamar('evaluate',['malicious command'],1000));assert.equal(calls.length,2,'unknown action never executed');
 }finally{wrong?.parar();client?.parar();server.parar();}
});

test('a replayed encrypted welcome cannot authenticate a fresh network connection',async()=>{
 const code=secure.newPairingCode(),nonce=secure.newChallenge(),oldClient=secure.newChallenge();
 const oldServer=new secure.SecureChannel(code,nonce+'.'+oldClient,'server');
 const replay=oldServer.seal({kind:'message',body:{t:'welcome',nome:'old-peer',versao:'0.4.0'}});
 const server=new WebSocketServer({port:0,host:'127.0.0.1'});await once(server,'listening');
 server.on('connection',ws=>{ws.send(JSON.stringify({protocol:secure.PROTOCOL,challenge:nonce}));ws.on('message',raw=>{assert.notEqual(JSON.parse(String(raw)).clientChallenge,oldClient);ws.send(replay);});});
 const peer=new network.Rede({versao:'0.4.0',edicao:'completa',port:server.address().port,discovery:false,executar:async()=>null,aoMudarStatus:()=>{},aoEvento:()=>{},log:()=>{}});
 try{peer.aplicar({papel:'principal',endereco:'127.0.0.1',codigo:code,meuCodigo:''});await deadline(()=>!!peer.status.erro);assert.equal(peer.conectado,false);}finally{peer.parar();for(const ws of server.clients)ws.terminate();await new Promise(r=>server.close(r));}
});

test('Advanced creation and runtime validation preserve timers, batches and known configuration limits',()=>{
 const options={quantidade:100,nomeBase:'Teste',comecarDe:1,modoProxy:'nenhum',tipoProxy:'http',etiqueta:'QA',sistema:'windows',site:'https://example.com',tempoAberto:{modo:'aleatorio',de:1,ate:3,minutos:1}};
 assert.equal(validation.validateCreation(options).quantidade,100);assert.throws(()=>validation.validateCreation({...options,quantidade:101}));
 assert.throws(()=>validation.validateCreation({...options,sistema:'macos'}));assert.throws(()=>validation.validTempo({modo:'aleatorio',de:10,ate:2}));
 assert.throws(()=>validation.validateCall('constructor',[]));assert.throws(()=>validation.validateCall('abrirPerfis',[[123]]));
 assert.throws(()=>validation.validateCall('clicarNavegador',[1,2,0.5]));
 const current={tentativasReabrir:3,apagarAoSair:false,etiquetaApagarAoSair:'QA',repoAtualizacao:'fixed',recursosExtras:{retryLeituras:false}};
 assert.equal(validation.validateConfig({tentativasReabrir:20},current).tentativasReabrir,20);
 assert.throws(()=>validation.validateConfig({apagarAoSair:true,etiquetaApagarAoSair:''},current));
 assert.throws(()=>validation.validateConfig({recursosExtras:{retryLeituras:'yes'}},current));
});

test('Comfy requests bind Bearer to a configured endpoint, refuse redirects, track own result and cancel only its queued ID',async()=>{
 const seen=[],id='synthetic-job-1';let completed=true;
 const server=http.createServer(async(req,res)=>{
  let body='';for await(const data of req)body+=data;seen.push({url:req.url,auth:req.headers.authorization,body:body?JSON.parse(body):undefined});res.setHeader('content-type','application/json');
  if(req.url==='/redirect'){res.writeHead(302,{location:'http://localhost:1/stolen'});res.end();return;}
  if(req.url==='/system_stats')res.end(JSON.stringify({system:{comfyui_version:'test'},devices:[]}));
  else if(req.url==='/prompt')res.end(JSON.stringify({prompt_id:id,number:0}));
  else if(req.url.startsWith('/history/'))res.end(JSON.stringify(completed?{[id]:{status:{completed:true},outputs:{save:{images:[{filename:'result.png',subfolder:'',type:'output'}]}}}}:{}));
  else if(req.url==='/queue')res.end('{}');else{res.writeHead(404);res.end('{}');}
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}`;
 try{
  comfy.configureCredentials(origin=>origin===base?'synthetic-secret':undefined);
  assert.equal((await comfy.testar(base)).endereco,base);assert.equal(seen[0].auth,'Bearer synthetic-secret');
  await assert.rejects(comfy.request(base,'/redirect'));assert.throws(()=>comfy.normalizeAddress('http://public.example'));
  assert.throws(()=>comfy.normalizeAddress('https://user:secret@example.com'));
  const files=await comfy.executar(base,{save:{class_type:'SaveImage',inputs:{}}},()=>{});assert.equal(files[0].nome,'result.png');
  completed=false;const abort=new AbortController(),result=comfy.executar(base,{save:{class_type:'SaveImage',inputs:{}}},()=>{},abort.signal);
  await deadline(()=>seen.filter(x=>x.url==='/prompt').length===2);await new Promise(r=>setTimeout(r,40));abort.abort();await assert.rejects(result,/Cancelado/);
  await deadline(()=>seen.some(x=>x.url==='/queue'));
  assert.deepEqual(seen.find(x=>x.url==='/queue').body,{delete:[id]});assert.ok(!seen.some(x=>['/interrupt','/free'].includes(x.url)||x.body?.clear));
  assert.equal(comfy.snapshotConnection(`http://127.0.0.1:${server.address().port+1}`).token,undefined);
  await assert.rejects(comfy.boundedBytes(new Response('a'.repeat(2000)),1000),/limite/);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));comfy.configureCredentials(()=>undefined);}
});

test('Comfy workflow port detects editable fields and never mutates the source graph',()=>{
 const graph={'1':{class_type:'CLIPTextEncode',inputs:{text:'old'}},'2':{class_type:'EmptyLatentImage',inputs:{width:512,height:512,batch_size:1}},'3':{class_type:'KSampler',inputs:{positive:['1',0],latent_image:['2',0],seed:1,steps:10,cfg:2}},'4':{class_type:'SaveImage',inputs:{images:['3',0]}}};
 const validated=flows.validarFluxo(graph),campos=flows.detectarCampos(validated),before=JSON.stringify(validated);
 const applied=flows.aplicar({id:'test',nome:'test',tipo:'imagem',grafo:validated,campos},{fluxoId:'test',prompt:'new',largura:768,altura:1024,semente:42,passos:20});
 assert.equal(applied['1'].inputs.text,'new');assert.equal(applied['2'].inputs.width,768);assert.equal(applied['2'].inputs.height,1024);assert.equal(applied['3'].inputs.seed,42);assert.equal(JSON.stringify(validated),before);
 assert.throws(()=>flows.validarFluxo(JSON.parse('{"__proto__":{"class_type":"X","inputs":{}}}')));
});

test('SOCKS5 keeps distinct session credentials on one gateway and round-trips clipboard URIs',async()=>{
 const isolatedStore={name:'synthetic-proxy-store',setup(b){
   b.onResolve({filter:/^\.\/store$/},()=>({path:'qa-store',namespace:'qa'}));
   b.onLoad({filter:/.*/,namespace:'qa'},()=>({contents:'export const store={proxies:[],setProxies(p){this.proxies=p}}'}));
 }};
 const {lerLinha,mesclarNaLista,proxyParaTexto}=await load('src/main/advanced/proxies.ts',[isolatedStore]);
 const {proxyUri}=await load('src/shared/proxy.ts');
 const endpoint={scheme:'socks5',host:'[2001:db8::1]',port:1080};
 const make=password=>proxyUri(endpoint,{username:'fixture',password});
 const a=lerLinha(make('a@:%'),'http'),b=lerLinha(make('b@:%'),'http');
 const duplicate=lerLinha(make('a@:%').replace('socks5:', 'socks5h:'),'http');
 const assigned=mesclarNaLista([a,b,duplicate]);
 assert.deepEqual(assigned.map(p=>p.id),[a.id,b.id,a.id]);
 assert.deepEqual(mesclarNaLista([b,a]).map(p=>p.id),[b.id,a.id]);
 assert.ok(assigned[0].senha==='a@:%' && assigned[1].senha==='b@:%');
 assert.equal(assigned[0].tipo,'socks5');
 assert.equal(proxyParaTexto(a),proxyUri(endpoint));
 assert.throws(()=>lerLinha('socks5://fixture:private%xx@example.invalid:1080','http'),
   err=>!String(err).includes('private'));
});
