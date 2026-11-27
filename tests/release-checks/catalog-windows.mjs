import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {execFile} from 'node:child_process';
import {join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {promisify} from 'node:util';
import {isolatedStudio} from './isolated-studio.mjs';

const flags=process.argv.slice(3);
if(flags.some(flag=>flag!=='--exigir-lote'))throw Error('Argumento de validação desconhecido. Confira --exigir-lote.');
const requireBatch=process.env.STUDIO_PUBLICAR==='true'||flags.includes('--exigir-lote');
const pinned=JSON.parse(await readFile('resources/engine-packages/bundled.json','utf8'));
const observations=new Map();
const server=createServer((req,res)=>{
  if(/^\/sample\/(normal|managed|batch-\d+)$/.test(req.url)){
    res.setHeader('Content-Type','text/html');res.setHeader('Cache-Control','no-store');
    res.end(`<!doctype html><script>(async()=>{
      const gl=document.createElement('canvas').getContext('webgl2'), ext=gl?.getExtension('WEBGL_debug_renderer_info');
      const gpu=await navigator.gpu?.requestAdapter();
      await fetch('/proof'+location.pathname,{method:'POST',body:JSON.stringify({
        windowSize:outerWidth+'x'+outerHeight,
        native:{cpu:navigator.hardwareConcurrency,ram:navigator.deviceMemory,width:screen.width,height:screen.height},
        vendor:ext?gl.getParameter(ext.UNMASKED_VENDOR_WEBGL):null,
        graphics:{texture:gl?.getParameter(gl.MAX_TEXTURE_SIZE)??null,storage:gpu?.limits.maxStorageBufferBindingSize??null,
          interStageComponents:!!gpu && 'maxInterStageShaderComponents' in gpu.limits,
          webglRenderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):null},ua:navigator.userAgent
      })});
    })()</script>`);
  }else if(req.url==='/hardware-worker.js'){
    res.setHeader('Content-Type','application/javascript');
    res.end('postMessage([navigator.hardwareConcurrency,navigator.deviceMemory])');
  }else if(req.url==='/normal'||req.url==='/advanced'){
    res.setHeader('Content-Type','text/html');
    res.end(`<!doctype html><script>
      const pageValues=[navigator.hardwareConcurrency,navigator.deviceMemory,screen.width,screen.height];
      const worker=new Worker('/hardware-worker.js');
      worker.onmessage=event=>{worker.terminate();fetch('/proof'+location.pathname,{method:'POST',body:JSON.stringify({page:pageValues,worker:event.data})});};
    </script>`);
  }else if(req.method==='POST'&&(/^\/proof\/sample\/(normal|managed|batch-\d+)$/.test(req.url)||['/proof/normal','/proof/advanced'].includes(req.url))){
    let text='';req.on('data',chunk=>{if(text.length<1024)text+=chunk;});req.on('end',()=>{
      try{observations.set(req.url,JSON.parse(text));}catch{/* The assertion below requires a valid receipt. */}
      res.writeHead(204).end();
    });
  }else res.writeHead(404).end();
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
let capacity;
const measuredIdentities=new Set();
try{await isolatedStudio(process.argv[2],async({open,close})=>{
  let {page,catalog}=await open();
  const addr='http://127.0.0.1:'+server.address().port;
  const adv=(name,...args)=>page.evaluate(([n,a])=>window.desktop.advanced.call(n,a),[name,args]);
  const profiles=(scope,name,...args)=>page.evaluate(([s,k,a])=>window.desktop[s][k](...a),[scope,name,args]);
  const base={tempoAberto:{modo:'sem-limite',minutos:10,de:5,ate:15},cookies:'desligado',quantidade:10,nomeBase:'QA catálogo',comecarDe:1,modoProxy:'nenhum',tipoProxy:'socks5',etiqueta:'QA',sistema:'windows',privacidade:'padrao',catalog:{mode:'auto'}};
  const primary=await page.evaluate(()=>window.desktop.checkFingerprintCatalog('primary'));
  assert.equal(pinned.length,1);
  const managedKey=pinned[0];
  const compatibility=await page.evaluate(key=>window.desktop.checkFingerprintCatalog(key),managedKey);
  assert.equal(compatibility.version,'160.0.8176.0');assert.equal(compatibility.total,2000);
  assert.equal(primary.version,'160.0.8176.0');assert.equal(primary.total,2000);
  await assert.rejects(page.evaluate(()=>window.desktop.checkFingerprintCatalog('privacy159-159.0.8154.33-b4bc6c1db7ebbde4')),/Chromium 160/);
  capacity=new Set(primary.eligible.map(x=>x.configuration)).size;
  console.log('Chromium '+primary.version+' · '+primary.eligible.length+' referências de janela.');
  const modes=page.getByRole('group',{name:'Modo de trabalho'});
  await modes.getByRole('button',{name:'Avançado',exact:true}).click();
  await page.locator('.advanced-page').getByRole('button',{name:'Criar em massa',exact:true}).click();
  const form=page.getByRole('dialog',{name:'Criar perfis em massa'});
  const privacy=form.getByLabel('Privacidade do perfil'),originalPolicy=await privacy.inputValue();
  await privacy.selectOption('pool-manual');assert.equal(await privacy.inputValue(),originalPolicy);
  assert.equal(await form.getByLabel('Fingerprint do catálogo').inputValue(),'manual');
  await form.getByText(new RegExp(primary.eligible.length+' de 2000 referências de janela')).waitFor();
  await form.getByLabel('Fingerprint do catálogo').selectOption('auto');
  await form.getByRole('button',{name:'Cancelar',exact:true}).click();
  await modes.getByRole('button',{name:'Normal',exact:true}).click();
  await page.getByRole('button',{name:'Novo perfil',exact:true}).click();
  const editor=page.locator('dialog.profile-editor');
  await editor.getByLabel('Motor do perfil').selectOption('privacy160');
  await editor.getByLabel('Fingerprint do catálogo').selectOption('manual');
  await editor.getByText(new RegExp(primary.eligible.length+' de 2000 referências de janela')).waitFor();
  assert.deepEqual(await editor.getByLabel('Motor do perfil').locator('option').evaluateAll(options=>options.map(o=>o.value)),['privacy160']);
  await editor.press('Escape');
  const draft={identity:{version:1,mode:'automatic'},proxy:{endpoint:null,auth:'none',observer:null,rotation:null},sharedLock:false};
  const settings={name:'QA normal',engine:'privacy160',group:'QA',home:''};
  if(!primary.eligible.length){
    await assert.rejects(profiles('profiles','create',settings,{...draft,catalog:{mode:'auto'}}),/compatíveis insuficientes/);
    assert.equal((await profiles('profiles','list')).length,0);
  }
  const batch=[];
  const compat=(action,input)=>page.evaluate(([a,i,k])=>window.desktop.compatibilityEngine(a,i,k),[action,input,managedKey]);
  const fixed=compatibility.eligible.find(e=>e.windowSize==='1280x720')??compatibility.eligible[0];
  const fixedNormal=primary.eligible.find(e=>e.windowSize==='1280x720')??primary.eligible[0];
  let managed,catalogNormal;
  if(fixed){
    const created=await compat('create',{name:'QA catálogo compatibilidade',home:'',catalog:{mode:'manual',id:fixed.id}});
    managed=created.profiles.find(p=>p.catalogReference===fixed.id).id;
  }
  if(fixedNormal){
    catalogNormal=await profiles('profiles','create',{...settings,name:'QA catálogo normal',home:''},
      {...draft,catalog:{mode:'manual',id:fixedNormal.id}});
  }
  if(capacity<10){
    await assert.rejects(adv('criarEmMassa',base),/compatíveis insuficientes/);
    assert.equal((await adv('listarPerfis')).length,0);
    // Explicit manual selections may deliberately share the native fingerprint.
    const layouts=[...new Map(primary.eligible.map(e=>[e.windowSize,e])).values()];
    for(const [i,entry] of layouts.slice(0,10).entries()){
      const create=await adv('criarEmMassa',{...base,quantidade:1,comecarDe:i+1,catalog:{mode:'manual',id:entry.id}});
      assert.equal(create.criados,1,JSON.stringify(create.erros));
    }
  }else{
    assert.equal((await adv('criarEmMassa',base)).criados,10);
  }
  {
    const rows=await adv('listarPerfis');
    for(const [i,row] of rows.entries()){
      const entry=primary.eligible.find(e=>e.id===row.catalogReference);
      assert.ok(entry);
      batch.push({id:row.id,reference:row.catalogReference,path:'/sample/batch-'+i,size:entry.windowSize,hardware:entry.hardware});
      await adv('definirSite',row.id,addr+'/sample/batch-'+i);
    }
    const expected=capacity>=10?10:Math.min(10,primary.distinctWindows);
    assert.equal(new Set(batch.map(p=>p.reference)).size,expected);
    if(capacity<10)assert.equal(new Set(batch.map(p=>p.size)).size,expected);
  }
  // Measure the legitimate hardware controls independently of catalogue eligibility.
  const identity={version:1,mode:'manual',languages:[],referenceTimeZone:null,webRTC:'inherit',hardware:{cpu:4,memory:8},
    display:{size:null,scale:null,screen:'layout',layout:{screen:'1920x1080',viewport:'1280x720'}}};
  const normal=await profiles('profiles','create',settings,{...draft,identity});
  const advanced=await profiles('advancedProfiles','create',{...settings,name:'QA avançado'},{...draft,identity});
  const config=await adv('obterConfig');
  await adv('salvarConfig',{janelas:{...config.janelas,ativo:false},aberturasSimultaneas:2,conferirIp:false,usarListaDeProxies:false,testarProxyAntes:false,limparRamAuto:false,reabrirSeCair:false});
  await adv('definirSite',advanced,addr+'/advanced');
  await close();({page,catalog}=await open());
  for(const [s,id] of [['profiles',normal],['advancedProfiles',advanced]]){
    const saved=await profiles(s,'getIdentity',id);assert.deepEqual(saved.hardware,identity.hardware);assert.deepEqual(saved.display,identity.display);
  }
  await profiles('profiles','openNormal',normal);
  await promisify(execFile)(join(catalog,'managed-engines',pinned.find(id=>id.startsWith('privacy160-')),'chrome.exe'),
    ['--user-data-dir='+join(catalog,'chromium160-profiles',normal),addr+'/normal'],{windowsHide:true,timeout:15000});
  await adv('listarPerfis');await adv('abrirPerfis',[advanced]);
  const deadline=Date.now()+60000;
  while((!observations.has('/proof/normal')||!observations.has('/proof/advanced'))&&Date.now()<deadline)await delay(200);
  for(const mode of ['normal','advanced'])assert.deepEqual(observations.get('/proof/'+mode),{page:[4,8,1920,1080],worker:[4,8]},mode);
  console.log('Após reiniciar: página e worker confirmaram a preferência explícita de 4 CPU e 8 GiB no Normal e no Avançado.');
  await adv('encerrarTodos');await profiles('profiles','close',normal);
  async function verify(path,expectedSize,result,hardware){
    const key='/proof'+path,end=Date.now()+75000;
    while(!observations.has(key)&&Date.now()<end)await delay(200);
    const reading=observations.get(key);
    assert.ok(reading,'A página não confirmou a abertura de '+path);
    assert.deepEqual(reading.native,hardware??result.native,path+' hardware');
    assert.deepEqual(reading.graphics,result.graphics,path+' gráficos');
    assert.ok(reading.ua.includes('Chrome/'+result.version.split('.')[0]+'.'),path+' versão');
    if(path.startsWith('/sample/batch-'))measuredIdentities.add(JSON.stringify([
      reading.ua,reading.vendor,reading.graphics.webglRenderer,reading.native.cpu,reading.native.ram,reading.native.width,reading.native.height
    ]));
    if(!hardware)assert.equal(reading.windowSize,expectedSize,path+' janela');
    observations.delete(key);
  }
  async function openMeasurement(key,folder,path){
    await promisify(execFile)(join(catalog,'managed-engines',key,'chrome.exe'),
      ['--user-data-dir='+folder,addr+path],{windowsHide:true,timeout:15000});
  }
  for(let pass=0;pass<2;pass++){
    observations.clear();
    const saved=await adv('listarPerfis');
    for(const item of batch){
      assert.equal(saved.find(p=>p.id===item.id)?.catalogReference,item.reference);
      const identity=await profiles('advancedProfiles','getIdentity',item.id);
      if(!item.hardware)assert.equal(identity.display.size,item.size);
    }
    if(managed){
      assert.equal((await compat('status')).profiles.find(p=>p.id===managed)?.catalogReference,fixed.id);
      await compat('open',managed);
      await openMeasurement(managedKey,join(catalog,'compatibility-profiles',managedKey,managed),'/sample/managed');
      await verify('/sample/managed',fixed.windowSize,compatibility);await compat('close',managed);
    }
    if(catalogNormal){
      await profiles('profiles','openNormal',catalogNormal);
      await openMeasurement(pinned.find(id=>id.startsWith('privacy160-')),join(catalog,'chromium160-profiles',catalogNormal),'/sample/normal');
      await verify('/sample/normal',fixedNormal.windowSize,primary,fixedNormal.hardware);await profiles('profiles','close',catalogNormal);
    }
    for(let i=0;i<batch.length;i+=2){
      const pair=batch.slice(i,i+2);
      await adv('abrirPerfis',pair.map(item=>item.id));
      await Promise.all(pair.map(item=>verify(item.path,item.size,primary,item.hardware)));
      await adv('encerrarTodos');
    }
    if(!pass){await close();({page,catalog}=await open());}
  }
  console.log(batch.length+' perfis persistentes · '+new Set(batch.map(p=>p.size)).size+' tamanhos de janela · '+measuredIdentities.size+' combinações observadas nos campos de deduplicação do catálogo, em duas aberturas.');
  const selected=new Set(batch.map(item=>primary.eligible.find(row=>row.id===item.reference).configuration));
  assert.equal(measuredIdentities.size,selected.size,'A diversidade anunciada diverge das leituras.');
  console.log('Normal e Avançado: páginas confirmaram 4 CPU, 8 GiB e tela 1920×1080 após reabrir a central.');
});}finally{server.closeAllConnections();await new Promise(ok=>server.close(ok));}
if(requireBatch)assert.equal(measuredIdentities.size,10,
  'Publicação bloqueada: o lote precisa de dez configurações distintas nos campos de deduplicação do JSON.');
