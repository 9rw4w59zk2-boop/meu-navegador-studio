import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join} from 'node:path';
import {readdir} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
import {isolatedStudio} from './isolated-studio.mjs';
import {socksFixture} from './socks5-fixture.mjs';

const binary=process.argv[2];
assert.ok(binary && process.platform==='win32');
const lab=await socksFixture();
async function until(fn,msg) {
  const end=Date.now()+60_000;
  do {if(await fn())return;await wait(250);} while(Date.now()<end);
  throw Error(msg);
}
try {
 await isolatedStudio(binary,async({open,close})=>{
  let {page,application,catalog}=await open();
  const adv=(key,...args)=>page.evaluate(([k,a])=>window.desktop.advanced.call(k,a),[key,args]);
  const profiles=(key,...args)=>page.evaluate(([k,a])=>window.desktop.profiles[k](...a),[key,args]);
  const modes=page.getByRole('group',{name:'Modo de trabalho'});
  await modes.getByRole('button',{name:'Avançado',exact:true}).click();
  await page.locator('.advanced-page').getByRole('button',{name:'Criar em massa',exact:true}).click();
  const form=page.getByRole('dialog',{name:'Criar perfis em massa'});
  const site=form.getByLabel('Site ao abrir',{exact:true});
  await site.fill('www.google.com.br');
  await site.press('Tab');
  assert.equal(await site.inputValue(),'https://www.google.com.br/');
  await form.getByRole('button',{name:'Cancelar',exact:true}).click();
  await modes.getByRole('button',{name:'Normal',exact:true}).click();
  const lines=[...lab.passwords.map(p=>'socks5://'+lab.user+':'+encodeURIComponent(p)+'@127.0.0.1:'+lab.authPort),'socks5://127.0.0.1:'+lab.plainPort];
  await adv('salvarConfig',{usarListaDeProxies:false,testarProxyAntes:false,conferirIp:false,reabrirSeCair:false,limparRamAuto:false,aberturasSimultaneas:2});
  const created=await adv('criarEmMassa',{quantidade:3,nomeBase:'QA rota',comecarDe:1,modoProxy:'lista',listaProxies:lines.join('\n'),tipoProxy:'socks5',etiqueta:'QA',sistema:'windows',site:lab.url('controle'),abrirAoCriar:false,tempoAberto:{modo:'sem-limite',minutos:10,de:5,ate:15},recarregar:{modo:'sem-limite',minutos:10,de:5,ate:15},cookies:'desligado'});
  assert.equal(created.criados,3,'Falha ao salvar as três rotas.');
  const ids=(await adv('listarPerfis')).sort((a,b)=>a.nome.localeCompare(b.nome)).map(p=>p.id);
  for(const [i,id] of ids.entries())await adv('definirSite',id,lab.url('advanced-'+i));
  await close();
  ({page,application,catalog}=await open());
  await adv('listarPerfis');
  await adv('abrirPerfis',ids);
  await until(()=>ids.every((_,i)=>lab.receipts.some(r=>r.tag==='advanced-'+i)),'O observador não recebeu confirmação dos três navegadores.');
  for(const [i] of ids.entries()){
   assert.ok(lab.receipts.filter(r=>r.tag==='advanced-'+i).every(r=>r.exit===i),'O perfil recebeu a saída SOCKS5 de outra credencial.');
   assert.ok(lab.lookups.includes(i),'O gateway não recebeu a consulta por nome.');
  }
  assert.equal((await page.evaluate(()=>window.desktop.workspace.running())).advanced,3);
  console.log('Avançado: 3 perfis simultâneos; 3 saídas independentes e DNS remoto após reiniciar.');
  await adv('encerrarTodos');
  const normal=await profiles('create',{name:'SOCKS QA normal',group:'QA',engine:'privacy160',home:''});
  const managed=join(catalog,'managed-engines');
  const engine=join(managed,(await readdir(managed)).find(n=>n.startsWith('privacy160-')),'chrome.exe');
  const forward=async (tag,id=normal)=>{
   try {await promisify(execFile)(engine,['--user-data-dir='+join(catalog,'chromium160-profiles',id),tag],{windowsHide:true,timeout:10000});}
   catch {throw Error('O Chromium não recebeu a navegação no perfil de teste.');}
  };
  async function checkNormal(tag,slot,direct=false){
   await profiles('openNormal',normal);
   await forward(lab.url(tag,direct));
   await until(()=>lab.receipts.some(r=>r.tag===tag && r.exit===slot),'Normal: rota esperada não observada ('+tag+').');
   await profiles('close',normal);
  }
  await checkNormal('direto',-1,true);
  const altered={version:1,mode:'manual',webRTC:'altered',referenceTimeZone:null,languages:[]};
  await profiles('setIdentity',normal,altered);
  await profiles('openNormal',normal);
  const policyCommand=[
    "$chrome=Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\"",
    "$main=@($chrome | Where-Object {$_.CommandLine -like \"*$env:QA_POLICY_PROFILE*\" -and $_.CommandLine -notmatch '--type='})",
    "if($main.Count -ne 1 -or $main[0].CommandLine -notmatch '--webrtc-ip-handling-policy=disable_non_proxied_udp'){exit 1}"
  ].join(';');
  await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-Command',policyCommand],{
    windowsHide:true,env:{...process.env,QA_POLICY_PROFILE:normal}
  });
  await profiles('close',normal);
  async function checkDirectPort(tag, expected) {
    await until(()=>lab.probes.some(p=>p.tag===tag),'Sem confirmação da página direta.');
    assert.equal(lab.probes.find(p=>p.tag===tag).reachable,expected);
  }
  await profiles('openNormal',normal);
  await forward(lab.url('policy-direto-controle',true));
  await checkDirectPort('policy-direto-controle',true);
  await profiles('close',normal);
  await profiles('setIdentity',normal,{...altered,protectedPorts:[lab.secondPort]});
  await profiles('openNormal',normal);
  await forward(lab.url('policy-direto',true));
  await checkDirectPort('policy-direto',false);
  await profiles('close',normal);
  await profiles('setIdentity',normal,{version:1,mode:'automatic'});
  console.log('Normal direto: política UDP entregue ao processo; porta protegida inacessível na página sem proxy externo.');
  const endpoint={scheme:'socks5',host:'127.0.0.1',port:lab.plainPort};
  await profiles('setProxy',normal,endpoint,'none');
  await checkNormal('sem-auth',2);
  endpoint.port=lab.authPort;
  async function saveAuth(pass,id=normal) {
   const popup=application.waitForEvent('window');
   const saved=profiles('setProxy',id,endpoint,'prompt');
   const modal=await popup;
   await modal.getByLabel('Usuário').fill(lab.user);
   await modal.getByLabel('Senha').fill(pass);
   await modal.getByRole('button',{name:'Confirmar'}).click();
   assert.ok(await saved);
  }
  await saveAuth(lab.passwords[0]);
  await checkNormal('com-auth',0);
  const extra=[];
  for (const name of ['Segunda rota','Terceira rota']) extra.push(await profiles('create',{name,group:'QA',engine:'privacy160',home:''}));
  await saveAuth(lab.passwords[1],extra[0]);
  await profiles('setProxy',extra[1],{...endpoint,port:lab.plainPort},'none');
  const normalIds=[normal,...extra];
  for(const id of normalIds) await profiles('openNormal',id);
  for(const [i,id] of normalIds.entries()) await forward(lab.url('normal-'+i),id);
  await until(()=>normalIds.every((_,i)=>lab.receipts.some(r=>r.tag==='normal-'+i)),'O observador não recebeu as três rotas do modo Normal.');
  for(const [i] of normalIds.entries())
    assert.ok(lab.receipts.filter(r=>r.tag==='normal-'+i).every(r=>r.exit===i),'Saída incorreta no modo Normal.');
  assert.equal((await profiles('list')).filter(p=>normalIds.includes(p.id)&&p.open).length,3);
  for(const id of normalIds) await profiles('close',id);
  console.log('Normal: três navegadores abertos simultaneamente, cada um na rota salva.');
  const manual={version:1,mode:'manual',webRTC:'altered',referenceTimeZone:null,languages:[],protectedPorts:[lab.secondPort]};
  const probe=async(tag,reachable)=>{
    await until(()=>lab.probes.some(p=>p.tag===tag),'Sem confirmação da página '+tag);
    const result=lab.probes.find(p=>p.tag===tag);
    assert.equal(result.reachable,reachable);assert.equal(result.rtc,'complete');assert.equal(result.udp,'0');
    console.log(tag,JSON.stringify(result));
  };
  await profiles('openNormal',normal);await forward(lab.url('policy-control'));
  await probe('policy-control',true);await profiles('close',normal);
  assert.ok(lab.targetAttempts.length>0);
  const attempts=lab.targetAttempts.length;
  await profiles('setIdentity',normal,manual);
  const snapshot=await profiles('getIdentity',normal);
  assert.deepEqual(snapshot.protectedPorts,[lab.secondPort]);
  await profiles('openNormal',normal);await forward(lab.url('policy-normal'));
  await probe('policy-normal',false);await profiles('close',normal);
  const base={canvas:'off',audio:'off',webglImage:'off',webglMetadata:'off',fontes:'off',graficos:'off',hardware:'off'};
  const batch=await adv('criarEmMassa',{quantidade:1,nomeBase:'QA políticas copiadas',comecarDe:1,modoProxy:'lista',listaProxies:lines[2],tipoProxy:'socks5',etiqueta:'QA',sistema:'windows',site:lab.url('policy-advanced'),abrirAoCriar:false,privacidade:'personalizada',ajustesPrivacidade:{...base,identidadeNormal:snapshot}});
  assert.equal(batch.criados,1);
  await close();({page,application,catalog}=await open());
  const target=(await adv('listarPerfis')).find(p=>p.nome.startsWith('QA políticas copiadas'));
  assert.deepEqual(await page.evaluate(id=>window.desktop.advancedProfiles.getIdentity(id),target.id),snapshot);
  await adv('abrirPerfis',[target.id]);await probe('policy-advanced',false);
  assert.equal(lab.targetAttempts.length,attempts,'Uma porta bloqueada chegou ao upstream.');
  await adv('encerrarTodos');
  const directSite=lab.url('policy-advanced-direto',true);
  const directBatch=await adv('criarEmMassa',{quantidade:1,nomeBase:'QA TCP direto',comecarDe:1,modoProxy:'nenhum',tipoProxy:'socks5',etiqueta:'QA',sistema:'windows',site:directSite,abrirAoCriar:false,privacidade:'personalizada',ajustesPrivacidade:{...base,identidadeNormal:snapshot}});
  assert.equal(directBatch.criados,1);
  const directProfile=(await adv('listarPerfis')).find(p=>p.nome.startsWith('QA TCP direto'));
  assert.deepEqual(await page.evaluate(id=>window.desktop.advancedProfiles.getIdentity(id),directProfile.id),snapshot);
  await adv('abrirPerfis',[directProfile.id]);
  await checkDirectPort('policy-advanced-direto',false);
  await adv('encerrarTodos');
  await saveAuth('rejeitado-no-ensaio');
  await profiles('openNormal',normal);
  await forward(lab.url('bloqueado',true));
  await until(async()=>/autentica/i.test((await profiles('list')).find(p=>p.id===normal)?.proxy?.error??''),'Recusa de autenticação sem erro no perfil.');
  const row=page.getByRole('row',{name:'SOCKS QA normal',exact:true});
  await row.getByText('Com erro',{exact:true}).waitFor();
  assert.ok(!lab.receipts.some(r=>r.tag==='bloqueado'));
  assert.equal((await profiles('list')).find(p=>p.id===normal)?.open,true);
  await profiles('close',normal);
  console.log('Normal: direto, SOCKS5 sem/com autenticação e recusa visível sem saída direta.');
 });
}finally{await lab.close();}
