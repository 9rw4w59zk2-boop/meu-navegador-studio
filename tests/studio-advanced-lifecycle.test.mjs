import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {build} from 'esbuild';

// Exercise the real scheduler against deferred native operations. No Chromium,
// public network, user catalog or credentials are used by these race tests.
const mocks = {
  './store': `export {store} from 'test:harness';`,
  './native-profiles': `import {control} from 'test:harness';
    export const abrirNavegador=(...args)=>control.open(...args);
    export const fecharNavegador=(...args)=>control.close(...args);
    export const trocarProxyDoPerfil=(...args)=>control.setProxy(...args);
    export const listarPerfis=async()=>[];
    export const criarPerfil=async()=>{throw Error('not used');};
    export const apagarPerfil=async()=>{throw Error('not used');};`,
  './log': `import {control} from 'test:harness';
    export const logErro=(...args)=>control.logs.push(['erro',...args]),logInfo=(...args)=>control.logs.push(['info',...args]),
      logOk=(...args)=>control.logs.push(['ok',...args]),logAviso=(...args)=>control.logs.push(['aviso',...args]);`,
  './ram': `export const usoRam=()=>({porcentagem:10});export const limparRam=async()=>({liberado:0,antes:10,depois:10});`,
  './cookies': `export const vigiarCookies=async()=>{};`,
  './diagnostico': `export const lerAmostraMidia=async()=>({});`,
  './player-teste': `export const urlPlayerDeTeste=()=>'';`,
  './diagnostico-falhas': `export const categorizarFalha=()=>'';export const ipsRepetidos=()=>{};`,
  './janelas': `export const retanguloDoSlot=()=>({});export const capacidadeGrade=()=>4;`,
  './proxies': `import {control} from 'test:harness';
    export class ProxiesEsgotados extends Error{}
    export const proximoProxy=()=>({host:'proxy.invalid',porta:1234,tipo:'http'});
    export const testarProxy=(...args)=>control.proxyTest(...args);
    export const proxyParaTexto=()=>'';export const lerLinha=()=>null;`
};
const harness=`export const control={};export const store={
  config:{},historicosPerfis:{},operations:[],
  salvarHistoricoPerfil(){},registrarOperacao(value){this.operations.push(value);}
};`;
const compiled=await build({stdin:{contents:`export {Motor} from './src/main/advanced/motor';export {BrowserUnavailableError} from './src/main/automation-lifecycle';export {control,store} from 'test:harness';`,resolveDir:process.cwd(),loader:'ts'},
  bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'controlled-native-lifecycle',setup(builder){
    builder.onResolve({filter:/.*/},args=>{
      if(args.path==='test:harness')return {path:args.path,namespace:'fixture'};
      if(args.importer.replaceAll('\\','/').endsWith('/advanced/motor.ts') && Object.hasOwn(mocks,args.path))return {path:args.path,namespace:'fixture'};
    });
    builder.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:args.path==='test:harness'?harness:mocks[args.path],loader:'js'}));
  }}]});
const {Motor,BrowserUnavailableError,control,store}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const deferred=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j;});return {promise,resolve,reject};};
const perfil={id:'07b6b112-af29-4c56-98d8-ac3719d0f3ce',nome:'Sintético avançado',etiquetas:[],plataforma:'windows',site:'https://example.invalid/'};

function setup(t){
  store.config={miniaturas:'desligadas',intervaloVerificacao:0,janelas:{ativo:false},manterAtivas:false,
    cookiesPadrao:'desligado',siteInicial:'https://example.invalid/',recursosExtras:{diarioOperacoes:true},
    intervaloEntreAberturasMs:0,aberturasSimultaneas:2,reabrirSeCair:true,tentativasReabrir:3};
  store.operations=[];
  control.logs=[];
  control.setProxy=async()=>{};
  control.close=async()=>{};
  control.open=async()=>{throw Error('Unexpected opening');};
  const motor=new Motor();t.after(()=>motor.dispose());return motor;
}
function browser(options={}){
  const result=new EventEmitter();let navigations=0,disconnects=0,reloads=0;
  const pages=[];
  const makePage=()=>{
    const page=new EventEmitter();let url='about:blank',closed=false;
    page.url=()=>url;page.isClosed=()=>closed;
    page.goto=async next=>{navigations++;url=next;await options.onGoto?.(next,page);return {status:()=>200};};
    page.reload=async()=>{reloads++;await options.onReload?.(page);return {status:()=>200};};
    page.evaluate=async()=>JSON.stringify({ip:'203.0.113.7',country:'Synthetic'});
    page.close=async()=>{closed=true;pages.splice(pages.indexOf(page),1);};
    page.bringToFront=async()=>{};page.mainFrame=()=>page;
    pages.push(page);return page;
  };
  if(options.initialPage!==false)makePage();
  result.connected=true;result.pages=async()=>[...pages];result.newPage=async()=>{await options.onNewPage?.(result);return makePage();};
  result.close=async()=>{await control.close();};
  result.disconnect=()=>{disconnects++;result.connected=false;result.emit('disconnected');};
  return {result,navigations:()=>navigations,reloads:()=>reloads,disconnects:()=>disconnects,pages};
}

const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function until(predicate){for(let i=0;i<100;i++){if(predicate())return;await tick();}assert.fail('Scheduler did not settle');}

test('closing while proxy selection awaits cancels the later native launch',async t=>{
  const motor=setup(t),proxy=deferred();
  store.config.usarListaDeProxies=true;store.config.testarProxyAntes=true;
  let opens=0,proxyWrites=0;
  control.proxyTest=()=>proxy.promise;control.open=async()=>{opens++;};control.setProxy=async()=>{proxyWrites++;};
  const opening=motor.abrirUm({perfil,slot:1});
  const closing=motor.encerrar([1]);
  assert.equal(motor.estado().navegadores.length,1,'slot remains owned until the pending opening finishes');
  proxy.resolve({ok:true});await Promise.all([opening,closing]);
  assert.equal(opens,0);assert.equal(proxyWrites,0);assert.equal(motor.estado().navegadores.length,0);
});

test('closing during native startup waits for shutdown and does not navigate a cancelled session',async t=>{
  const motor=setup(t),started=deferred(),openingGate=deferred(),fake=browser();let active=false;
  control.open=async()=>{active=true;started.resolve();await openingGate.promise;return fake.result;};
  control.close=async()=>{await openingGate.promise;active=false;};
  const opening=motor.abrirUm({perfil,slot:1});await started.promise;
  const closing=motor.encerrar([1]);openingGate.resolve();await Promise.all([opening,closing]);
  assert.equal(active,false);assert.equal(fake.navigations(),0);assert.equal(motor.estado().navegadores.length,0);
});

test('native close rejection retains the session, reports failure and can be retried',async t=>{
  const motor=setup(t),fake=browser();
  control.open=async()=>fake.result;
  await motor.abrirUm({perfil,slot:1});assert.equal(fake.navigations(),1);
  control.close=async()=>{throw Error('Falha sintética ao fechar');};
  await assert.rejects(motor.encerrar([1]),/Falha sintética/);
  assert.equal(fake.result.connected,true);assert.equal(fake.disconnects(),0);
  assert.equal(motor.estado().navegadores.length,1);assert.equal(motor.estado().navegadores[0].status,'erro');
  assert.equal(store.operations.filter(op=>op.tipo==='fechar').at(-1).estado,'erro');
  control.close=async()=>{};await motor.encerrar([1]);
  assert.equal(motor.estado().navegadores.length,0);assert.equal(fake.disconnects(),1);
  assert.equal(store.operations.filter(op=>op.tipo==='fechar').at(-1).estado,'concluida');
});

test('ten unlimited profiles keep all ten sessions with only two starts in flight',async t=>{
  const motor=setup(t),profiles=Array.from({length:10},(_,i)=>({...perfil,id:`profile-${i}`,nome:`Perfil ${i}`}));
  const gates=new Map(profiles.map(p=>[p.id,deferred()])),opened=[],browsers=[];
  let pending=0,peak=0,closes=0;
  control.close=async()=>{closes++;};
  control.open=async id=>{
    opened.push(id);pending++;peak=Math.max(peak,pending);
    await gates.get(id).promise;pending--;
    const fake=browser();browsers.push(fake);return fake.result;
  };
  motor.abrir(profiles,{tempoAberto:{modo:'sem-limite',minutos:0,de:0,ate:0},
    recarregar:{modo:'sem-limite',minutos:0,de:0,ate:0},aoAcabar:'reabrir'});
  assert.equal(opened.length,2);
  for(let i=0;i<10;i++){
    await until(()=>opened.includes(profiles[i].id));gates.get(profiles[i].id).resolve();await tick();
  }
  await until(()=>motor.estado().navegadores.filter(n=>n.status==='ok').length===10);
  assert.equal(peak,2);assert.equal(opened.length,10);assert.equal(closes,0);
  for(const n of motor.estado().navegadores){
    assert.equal(n.fechaEm,undefined);assert.equal(n.proximoF5,undefined);assert.equal(n.reabreAoAcabar,false);
  }
  motor.verificarTempos();await tick();
  assert.equal(closes,0);assert.equal(motor.estado().navegadores.length,10);
  assert.ok(browsers.every(b=>b.result.connected));
});

test('IP control interruption is retried at most three times and does not starve nine healthy profiles',async t=>{
  const motor=setup(t),profiles=Array.from({length:10},(_,i)=>({...perfil,id:`profile-${i}`,nome:`Perfil ${i}`}));
  store.config.conferirIp=true;
  const opened=[],broken=[],healthy=[];let closes=0;
  control.close=async()=>{closes++;};
  control.open=async id=>{
    opened.push(id);
    const fake=browser(id===profiles[0].id?{onNewPage:async result=>{
      result.connected=false;result.disconnectReason='context-closed';
      result.emit('disconnected');result.emit('disconnected');
      throw new BrowserUnavailableError('context-closed');
    }}:{});
    (id===profiles[0].id?broken:healthy).push(fake);return fake.result;
  };
  motor.abrir(profiles,{recarregar:{modo:'fixo',minutos:1,de:0,ate:0}});
  await until(()=>opened.length===13 && motor.estado().navegadores.every(n=>n.status!=='abrindo'));
  assert.deepEqual(opened.slice(0,10),profiles.map(p=>p.id),'retry runs behind the original pending profiles');
  assert.equal(broken.length,4,'one initial opening plus three retries');assert.equal(healthy.length,9);
  assert.equal(closes,0,'failed controls cannot evict healthy profiles');
  const failed=motor.estado().navegadores.find(n=>n.perfilId===profiles[0].id);
  assert.equal(failed.quedas,4,'duplicate notifications count once for each opening');
  assert.equal(failed.status,'erro');assert.match(failed.erro,/Limite de 3 reaberturas automáticas/);
  assert.equal(failed.proximoF5,undefined);
  assert.ok(healthy.every(b=>b.result.connected));
  // Even an old/scheduled F5 deadline must not open a fifth browser.
  failed.proximoF5=Date.now()-1;motor.verificarTempos();
  await assert.rejects(motor.f5(failed.slot),/Limite de 3 reaberturas automáticas/);
  await tick();assert.equal(opened.length,13);
  const messages=control.logs.map(l=>l.slice(1).join(' ')).join('\n');
  assert.doesNotMatch(messages,/continua aberto|caiu sozinho|queda \d/);
  assert.equal(store.operations.filter(op=>op.tipo==='abrir'&&op.perfilId===profiles[0].id&&op.estado==='concluida').length,0);
});

test('recovery waits for the interrupted navigation and stale callbacks cannot alter its replacement',async t=>{
  const motor=setup(t),navigation=deferred(),entered=deferred(),first=browser({onGoto:async()=>{
    entered.resolve();await navigation.promise;
  }}),second=browser();let opens=0;
  control.open=async()=>++opens===1?first.result:second.result;
  motor.abrir([perfil]);await entered.promise;
  first.result.connected=false;first.result.disconnectReason='connection-lost';
  first.result.emit('disconnected');first.result.emit('disconnected');
  await tick();assert.equal(opens,1,'no overlapping native open of the same UUID');
  navigation.reject(new Error('browserContext.newPage: Target page, context or browser has been closed'));
  await until(()=>opens===2 && motor.estado().navegadores[0]?.status==='ok');
  assert.equal(motor.estado().navegadores[0].quedas,1);
  first.result.emit('disconnected');
  first.pages[0].emit('requestfailed',{isNavigationRequest:()=>true,frame:()=>first.pages[0],failure:()=>({errorText:'net::ERR_CONNECTION_RESET'})});
  await tick();assert.equal(opens,2);assert.equal(motor.estado().navegadores[0].status,'ok');
  assert.equal(second.result.connected,true);
  assert.ok(control.logs.some(l=>l.some(v=>String(v).includes('não confirma a saída do processo'))));
});

test('an already closed context is bounded and cancelled ownership never restarts',async t=>{
  const motor=setup(t);let opens=0;
  control.open=async()=>{opens++;const fake=browser();fake.result.connected=false;fake.result.disconnectReason='context-closed';return fake.result;};
  motor.abrir([perfil]);await until(()=>opens===4&&motor.estado().navegadores[0]?.status==='erro');
  assert.match(motor.estado().navegadores[0].erro,/Limite de 3/);
  // Explicit close/open establishes a new intent, but a cancelled generation
  // is not counted as an unexpected interruption and cannot auto-reopen.
  await motor.encerrar([1]);
  control.open=async()=>{opens++;throw new BrowserUnavailableError('cancelled');};
  motor.abrir([perfil]);await until(()=>motor.estado().navegadores[0]?.status==='erro');
  await tick();assert.equal(opens,5);assert.equal(motor.estado().navegadores[0].quedas,0);
});

test('an IP probe always leaves the session page open and an ordinary IP failure permits navigation',async t=>{
  const motor=setup(t);store.config.conferirIp=true;
  let probeCloses=0;
  const fake=browser({initialPage:false,onNewPage:async result=>{
    // First newPage is the owned session page; next is only the IP probe.
    if((await result.pages()).length===1)probeCloses++;
  },onGoto:async url=>{
    if(url.startsWith('https://example.invalid'))return;
    throw new Error('synthetic IP service unavailable');
  }});
  control.open=async()=>fake.result;
  await motor.abrirUm({perfil,slot:1});
  assert.equal(probeCloses,1);assert.equal(fake.pages.length,1);
  assert.equal(fake.pages[0].url(),perfil.site);assert.equal(fake.result.connected,true);
  assert.equal(motor.estado().navegadores[0].status,'ok');assert.equal(motor.estado().navegadores[0].quedas,0);
  assert.ok(control.logs.some(l=>l.some(v=>String(v).includes('A navegação ainda será verificada'))));
  assert.ok(control.logs.some(l=>l[0]==='ok'&&l.some(v=>String(v).includes('aberto em'))));
});

test('opted-in F5 and close/reopen timers still operate on a healthy session',async t=>{
  const motor=setup(t);let reloads=0,closes=0,opens=0;
  control.open=async()=>{opens++;return browser({onReload:async()=>{reloads++;}}).result;};
  control.close=async()=>{closes++;};
  const fixed={modo:'fixo',minutos:1,de:0,ate:0};
  await motor.abrirUm({perfil,slot:1,duracaoMs:60_000,tempoAberto:fixed,recarregar:fixed,
    aoAcabar:'reabrir',tempoFechado:fixed});
  let state=motor.estado().navegadores[0];state.proximoF5=Date.now()-1;
  motor.verificarTempos();await until(()=>reloads===1&&state.proximoF5>Date.now());
  assert.equal(closes,0);state.fechaEm=Date.now()-1;
  motor.verificarTempos();await until(()=>motor.estado().ciclosEmEspera.length===1);
  assert.equal(closes,1);assert.equal(motor.estado().navegadores.length,0);
  motor.reabrirCicloAgora(1);await until(()=>motor.estado().navegadores[0]?.status==='ok');
  state=motor.estado().navegadores[0];
  assert.equal(opens,2);assert.equal(state.reabreAoAcabar,true);
  assert.ok(state.fechaEm>Date.now());assert.ok(state.proximoF5>Date.now());assert.equal(state.quedas,0);
});

test('closing a connected session uses its owned generation instead of a bare UUID',async t=>{
  const motor=setup(t),fake=browser();let closesOwned=0;
  control.open=async()=>fake.result;
  control.close=async()=>{throw Error('Bare UUID close must not run for an attached session');};
  fake.result.close=async()=>{closesOwned++;};
  await motor.abrirUm({perfil,slot:1});await motor.encerrar([1]);
  assert.equal(closesOwned,1);assert.equal(motor.estado().navegadores.length,0);
});

test('profile proxy diagnostic uses the open browser and closes only the diagnostic tab',async t=>{
 const motor=setup(t),fake=browser();
 control.open=async()=>fake.result;
 control.proxyTest=()=>{throw Error('Unexpected standalone proxy test');};
 await motor.abrirUm({perfil:{...perfil,proxyTexto:'socks5://proxy.example.invalid:1080'},slot:1});
 const tabs=await fake.result.pages();
 const result=await motor.diagnosticarProxy(1);
 assert.equal(result.ok,true);assert.equal(result.metodo,'navegador');
 assert.equal(result.pais,'Synthetic');
 assert.deepEqual(await fake.result.pages(),tabs);
});

test('F5 automático recarrega uma página real ao vencer e registra sucesso',async t=>{
  const motor=setup(t),fake=browser();control.open=async()=>fake.result;
  await motor.abrirUm({perfil,slot:1,recarregar:{modo:'fixo',minutos:1,de:1,ate:1}});
  const info=motor.estado().navegadores[0];assert.equal(info.status,'ok');
  info.proximoF5=Date.now()-1;
  motor.verificarTempos();
  await until(()=>fake.reloads()===1);
  await until(()=>control.logs.some(row=>row[0]==='ok'&&row.join(' ').includes('F5 executado')));
  await until(()=>info.proximoF5>Date.now());
  assert.equal(fake.navigations(),1,'o F5 não pode abrir uma nova página desnecessária');
});

test('F5 automático deixa erro visível quando o navegador recusa recarga',async t=>{
  const motor=setup(t),fake=browser({onReload:async()=>{throw new Error('falha sintética de recarga')}});
  control.open=async()=>fake.result;
  await motor.abrirUm({perfil,slot:1,recarregar:{modo:'fixo',minutos:1,de:1,ate:1}});
  const info=motor.estado().navegadores[0];info.proximoF5=Date.now()-1;
  motor.verificarTempos();
  await until(()=>control.logs.some(row=>row[0]==='aviso'&&row.join(' ').includes('Falha no F5 agendado')));
  assert.equal(fake.reloads(),1);
  assert.equal(info.siteOk,false);
  await until(()=>info.proximoF5>Date.now());
});
