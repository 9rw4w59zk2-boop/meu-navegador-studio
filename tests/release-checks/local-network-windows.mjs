import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {isolatedStudio} from './isolated-studio.mjs';

const observed=new Map(),firstParty=new Map(),thirdParty=new Map();
async function medirPagina() {
  const text=document.createElement('span');
  text.textContent='Edição 日本語 🌎';
  document.body.append(text);
  const range=document.createRange();
  range.selectNodeContents(text);
  const selection=getSelection();
  selection.removeAllRanges();selection.addRange(range);
  const geometry=range.getBoundingClientRect().width;
  const hidden=document.createElement('span');
  hidden.hidden=true;
  hidden.textContent='texto sem caixa de layout';
  document.body.append(hidden);
  const hiddenRange=document.createRange();
  hiddenRange.selectNodeContents(hidden);
  const box=document.createElement('div');
  box.style.width='170.046875px';
  document.body.append(box);
  const flat=box.getBoundingClientRect();
  box.style.height='12px';
  const boxWidth=box.getBoundingClientRect().width;
  const layoutWidth=getComputedStyle(box).width;
  box.remove();
  const emptyGeometry=[hidden,hiddenRange].map(item=>{
    const {x,y,width,height}=item.getBoundingClientRect();
    return [x,y,width,height,item.getClientRects().length];
  });
  hidden.remove();
  const webgl=['webgl','webgl2'].map(api=>{
    const gl=document.createElement('canvas').getContext(api);
    if (!gl) return null;
    gl.clearColor(1,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);
    const pixel=new Uint8Array(4);gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
    return {pixel:Array.from(pixel),vendor:gl.getParameter(gl.VENDOR),renderer:gl.getParameter(gl.RENDERER)};
  });
  let audio;
  try { const ctx=new OfflineAudioContext(1,256,44100);audio=(await ctx.startRendering()).length; } catch {audio='blocked'}
  const devices=await navigator.mediaDevices.enumerateDevices();
  return {cpu:navigator.hardwareConcurrency,ram:navigator.deviceMemory,lang:navigator.language,
    zone:Intl.DateTimeFormat().resolvedOptions().timeZone,window:[outerWidth,outerHeight],screen:[screen.width,screen.height],
    webgl,audio,geometry,emptyGeometry,boxWidth,layoutWidth,flat:[flat.width,flat.height],selection:selection.toString()===text.textContent,
    camera:(await navigator.permissions.query({name:'camera'})).state,
    microphone:(await navigator.permissions.query({name:'microphone'})).state,
    devices:devices.map(d=>d.kind),font:document.fonts.check('16px "Segoe UI"')};
}
const server=createServer((req,res)=>{
  const u=new URL(req.url,'http://localhost');
  const mode=u.searchParams.get('mode');
  if(u.pathname==='/seed'){
    res.writeHead(302,{'Set-Cookie':'studio_probe=1; SameSite=None; Secure; HttpOnly; Path=/','Location':'/first?mode='+mode}).end();return;
  }
  if(u.pathname==='/first'){
    firstParty.set(mode,req.headers.cookie?.includes('studio_probe=1')??false);
    res.writeHead(302,{Location:'http://127.0.0.1:'+server.address().port+'/'+mode+'?seeded=1'}).end();return;
  }
  if(u.pathname==='/third'){
    thirdParty.set(mode,req.headers.cookie?.includes('studio_probe=1')??false);
    res.writeHead(200,{'Content-Type':'text/html'}).end('OK');return;
  }
  if(/^\/(normal|advanced)$/.test(u.pathname)&&!u.searchParams.has('seeded')){
    res.writeHead(302,{Location:'http://localhost:'+server.address().port+'/seed?mode='+u.pathname.slice(1)}).end();return;
  }
  if(u.pathname==='/result'){
    observed.set(u.searchParams.get('mode'),{states:u.searchParams.get('states'),rtc:u.searchParams.get('rtc'),jsDnt:u.searchParams.get('dnt'),httpDnt:req.headers.dnt,surfaces:JSON.parse(u.searchParams.get('surfaces'))});
    res.writeHead(204).end(); return;
  }
  res.setHeader('Content-Type','text/html; charset=utf-8');
  if(!/^\/(normal|advanced)$/.test(u.pathname)){res.writeHead(404).end();return;}
  res.end('<iframe src="http://localhost:'+server.address().port+'/third?mode='+u.pathname.slice(1)+'"></iframe><script>(async()=>{const names=["local-network","loopback-network","local-network-access"];const states=await Promise.all(names.map(async name=>{try{return (await navigator.permissions.query({name})).state}catch{return "unsupported"}}));let rtc="permitted";try{new RTCPeerConnection().close()}catch{rtc="blocked"}const surfaces=await ('+medirPagina.toString()+')();await fetch("/result?surfaces="+encodeURIComponent(JSON.stringify(surfaces))+"&dnt="+navigator.doNotTrack+"&rtc="+rtc+"&mode="+location.pathname.slice(1)+"&states="+states.join(","))})()</script>');
});
server.listen(0,'127.0.0.1');await once(server,'listening');
const url='http://127.0.0.1:'+server.address().port;
async function confirm(mode){
  const end=Date.now()+120000;
  while((!observed.has(mode)||!thirdParty.has(mode))&&Date.now()<end)await wait(250);
  const reading=observed.get(mode);assert.ok(reading,'Sem medição em '+mode);
  console.log(mode+' · leituras da página '+JSON.stringify(reading.surfaces));
  assert.equal(reading.rtc,'blocked');
  assert.equal(reading.jsDnt,'1');assert.equal(reading.httpDnt,'1');
  assert.equal(firstParty.get(mode),true,'O controle primário precisa receber o cookie.');
  assert.equal(thirdParty.get(mode),false,'A requisição de terceiro precisa chegar sem o cookie.');
  console.log(mode+' · DNT 1 em JS e HTTP, cookie recebido no site primário e bloqueado no iframe de terceiro.');
  const m=reading.surfaces;
  assert.equal(m.cpu,4);assert.equal(m.ram,4);assert.equal(m.lang,'fr-FR');assert.equal(m.zone,'Europe/Paris');
  assert.deepEqual(m.window,[1024,680]);
  assert.ok(m.selection && m.geometry>0);
  assert.deepEqual(m.emptyGeometry,[[0,0,0,0,0],[0,0,0,0,0]]);
  assert.deepEqual(m.flat,[170.046875,0]);
  assert.equal(m.boxWidth,170);
  assert.ok(parseFloat(m.layoutWidth)>170);
  assert.equal(m.audio,256);
  if(mode==='advanced'){assert.equal(m.camera,'denied');assert.equal(m.microphone,'denied');}
  for (const gl of m.webgl){assert.ok(gl);assert.deepEqual(gl.pixel,[255,0,0,255]);}
  const states=reading.states;
  console.log(mode+' · WebRTC bloqueado; rede local / loopback / legado: '+states);
  const result=states.split(',');
  assert.ok(result.every(v=>v==='denied'||v==='unsupported') && result.includes('denied'));
}
try{
  await isolatedStudio(process.argv[2]??'--source',async({open,close})=>{
    let {page,catalog}=await open();
    const adv=(name,...args)=>page.evaluate(([n,a])=>window.desktop.advanced.call(n,a),[name,args]);
    const profiles=(name,...args)=>page.evaluate(([n,a])=>window.desktop.profiles[n](...a),[name,args]);
    await adv('salvarConfig',{conferirIp:false,usarListaDeProxies:false,reabrirSeCair:false,limparRamAuto:false});
    await page.getByRole('button',{name:'Novo perfil',exact:true}).click();
    await page.getByLabel('Nome do perfil',{exact:true}).fill('Normal QA local');
    await page.getByText('Gerenciar predefinições pessoais',{exact:true}).click();
    await page.getByRole('button',{name:'+ Criar minha predefinição'}).click();
    await page.getByRole('button',{name:'Tudo Off',exact:true}).click();
    await page.getByPlaceholder('Ex.: Meu padrão de perfis').fill('Rede privada QA');
    await page.getByLabel(/Do Not Track.*Envia/).selectOption('send');
    await page.getByLabel(/^Cookies de terceiros/).selectOption('block');
    await page.getByLabel(/^CPU divulgada/).selectOption('4');
    await page.getByLabel(/^RAM divulgada/).selectOption('4');
    await page.getByLabel(/^Idiomas de conteúdo/).fill('fr-FR');
    await page.getByLabel(/^Fuso IANA/).fill('Europe/Paris');
    await page.getByLabel(/^Família sans-serif/).selectOption('Segoe UI');
    await page.getByLabel(/^Tamanho inicial da janela/).fill('1024x680');
    await page.getByLabel(/^MAC de referência/).fill('02:00:00:00:00:ab');
    await page.getByLabel(/^Nome de referência/).fill('studio-qa');
    await page.getByLabel(/^Client Rects/).selectOption('noise');
    await page.getByLabel(/^WebRTC/).selectOption('blocked');
    await page.getByLabel(/^Acesso de sites à rede local/).selectOption('block');
    await page.getByRole('button',{name:'Salvar minha predefinição'}).click();
    await page.getByLabel('Aplicar predefinição pessoal').selectOption({label:'Rede privada QA'});
    await page.getByRole('button',{name:'Criar',exact:true}).click();
    await page.getByRole('row',{name:'Normal QA local',exact:true}).waitFor();
    const [profile]=await profiles('list');
    await close();({page}=await open());
    assert.equal((await profiles('getIdentity',profile.id)).blockLocalNetwork,true);
    const restored=await profiles('getIdentity',profile.id);
    assert.equal(restored.clientRectsNoise,true);
    assert.equal(restored.macAddress,'02:00:00:00:00:AB');
    assert.equal(restored.deviceName,'STUDIO-QA');
    await profiles('openNormal',profile.id);
    const [engine]=JSON.parse(await readFile('resources/engine-packages/bundled.json','utf8'));
    await promisify(execFile)(join(catalog,'managed-engines',engine,'chrome.exe'),['--user-data-dir='+join(catalog,'chromium160-profiles',profile.id),url+'/normal'],{windowsHide:true,timeout:15000});
    await confirm('normal');await profiles('close',profile.id);
    const media={camera:'block',microphone:'block'};
    await profiles('setMedia',profile.id,media);
    const identity=await profiles('getIdentity',profile.id);
    await page.getByRole('button',{name:'Novo perfil',exact:true}).click();
    await page.getByText('Gerenciar predefinições pessoais',{exact:true}).click();
    await page.getByRole('button',{name:'+ Criar minha predefinição'}).click();
    await page.getByLabel('Perfil Normal de origem').selectOption(profile.id);
    await page.getByRole('button',{name:'Copiar todos os controles'}).click();
    await page.getByText('Configuração completa copiada',{exact:true}).waitFor();
    await page.getByPlaceholder('Ex.: Meu padrão de perfis').fill('Cópia QA');
    await page.getByRole('button',{name:'Salvar minha predefinição'}).click();
    await page.getByText('Cópia QA',{exact:true}).first().waitFor({state:'attached'});
    await close();({page}=await open());
    const preset=(await adv('obterConfig')).predefinicoesPrivacidade.find(item=>item.nome==='Cópia QA');
    assert.deepEqual(preset?.ajustes.identidadeNormal,identity);
    assert.deepEqual(preset.ajustes.midiaNormal,media);
    const created=await adv('criarEmMassa',{quantidade:1,nomeBase:'Avançado QA local',comecarDe:1,sistema:'windows',modoProxy:'nenhum',tipoProxy:'http',etiqueta:'QA',site:url+'/advanced',privacidade:'personalizada',ajustesPrivacidade:preset.ajustes,abrirAoCriar:false});
    assert.equal(created.criados,1);const [other]=await adv('listarPerfis');
    assert.deepEqual(await page.evaluate(id=>window.desktop.advancedProfiles.getMedia(id),other.id),media);
    await adv('definirSite',other.id,url+'/advanced');await adv('abrirPerfis',[other.id]);
    await confirm('advanced');await adv('encerrarTodos');
  });
}finally{server.closeAllConnections();await new Promise(done=>server.close(done));}
