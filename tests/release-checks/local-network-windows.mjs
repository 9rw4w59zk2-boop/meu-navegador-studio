import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {isolatedStudio} from './isolated-studio.mjs';

const observed=new Map();
const server=createServer((req,res)=>{
  const u=new URL(req.url,'http://localhost');
  if(u.pathname==='/result'){
    observed.set(u.searchParams.get('mode'),{states:u.searchParams.get('states'),rtc:u.searchParams.get('rtc')});
    res.writeHead(204).end(); return;
  }
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.end('<script>(async()=>{const names=["local-network","loopback-network","local-network-access"];const states=await Promise.all(names.map(async name=>{try{return (await navigator.permissions.query({name})).state}catch{return "unsupported"}}));let rtc="permitted";try{new RTCPeerConnection().close()}catch{rtc="blocked"}await fetch("/result?rtc="+rtc+"&mode="+location.pathname.slice(1)+"&states="+states.join(","))})()</script>');
});
server.listen(0,'127.0.0.1');await once(server,'listening');
const url='http://127.0.0.1:'+server.address().port;
async function confirm(mode){
  const end=Date.now()+120000;
  while(!observed.has(mode)&&Date.now()<end)await wait(250);
  const reading=observed.get(mode);assert.ok(reading,'Sem medição em '+mode);
  assert.equal(reading.rtc,'blocked');
  const states=reading.states;
  console.log(mode+' · WebRTC bloqueado; rede local / loopback / legado: '+states);
  const result=states.split(',');
  assert.ok(result.every(v=>v==='denied'||v==='unsupported') && result.includes('denied'));
}
try{
  await isolatedStudio('--source',async({open,close})=>{
    let {page,catalog}=await open();
    const adv=(name,...args)=>page.evaluate(([n,a])=>window.desktop.advanced.call(n,a),[name,args]);
    const profiles=(name,...args)=>page.evaluate(([n,a])=>window.desktop.profiles[n](...a),[name,args]);
    const ajustes={canvas:'off',audio:'off',webglImage:'off',webglMetadata:'off',fontes:'off',graficos:'off',hardware:'off',redeLocal:'block',rtc:'blocked'};
    await adv('salvarConfig',{conferirIp:false,usarListaDeProxies:false,reabrirSeCair:false,limparRamAuto:false});
    await page.getByRole('button',{name:'Novo perfil',exact:true}).click();
    await page.getByLabel('Nome do perfil',{exact:true}).fill('Normal QA local');
    await page.getByText('Gerenciar predefinições pessoais',{exact:true}).click();
    await page.getByRole('button',{name:'+ Criar minha predefinição'}).click();
    await page.getByRole('button',{name:'Tudo Off',exact:true}).click();
    await page.getByPlaceholder('Ex.: Meu padrão de perfis').fill('Rede privada QA');
    await page.getByLabel(/^WebRTC/).selectOption('blocked');
    await page.getByLabel(/^Acesso de sites à rede local/).selectOption('block');
    await page.getByRole('button',{name:'Salvar minha predefinição'}).click();
    await page.getByLabel('Aplicar predefinição pessoal').selectOption({label:'Rede privada QA'});
    await page.getByRole('button',{name:'Criar',exact:true}).click();
    await page.getByRole('row',{name:'Normal QA local',exact:true}).waitFor();
    const [profile]=await profiles('list');
    await close();({page}=await open());
    assert.equal((await profiles('getIdentity',profile.id)).blockLocalNetwork,true);
    await profiles('openNormal',profile.id);
    const [engine]=JSON.parse(await readFile('resources/engine-packages/bundled.json','utf8'));
    await promisify(execFile)(join(catalog,'managed-engines',engine,'chrome.exe'),['--user-data-dir='+join(catalog,'chromium160-profiles',profile.id),url+'/normal'],{windowsHide:true,timeout:15000});
    await confirm('normal');await profiles('close',profile.id);
    const created=await adv('criarEmMassa',{quantidade:1,nomeBase:'Avançado QA local',comecarDe:1,sistema:'windows',modoProxy:'nenhum',tipoProxy:'http',etiqueta:'QA',site:url+'/advanced',privacidade:'personalizada',ajustesPrivacidade:ajustes,abrirAoCriar:false});
    assert.equal(created.criados,1);const [other]=await adv('listarPerfis');
    await adv('definirSite',other.id,url+'/advanced');await adv('abrirPerfis',[other.id]);
    await confirm('advanced');await adv('encerrarTodos');
  });
}finally{server.closeAllConnections();await new Promise(done=>server.close(done));}
