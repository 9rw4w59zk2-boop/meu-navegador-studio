import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import {isolatedStudio} from './isolated-studio.mjs';

const visits=new Map();
const server=http.createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if (/^\/proof\/[01]\/SecurityError$/.test(req.url)) {
    visits.set(req.url,(visits.get(req.url)??0)+1);
  }
  res.setHeader('Content-Type','text/html');
  res.end('<script>let result="native";try{document.createElement("canvas").getContext("2d").getImageData(0,0,1,1)}catch(e){result=e.name}fetch("/proof"+location.pathname+"/"+result)</script>');
});
async function until(fn,ms=30000){
  const end=Date.now()+ms;
  do{if(await fn())return;await wait(300);}while(Date.now()<end);
  throw Error('Tempo esgotado em '+fn.name);
}
server.listen(0,'127.0.0.1');
await once(server,'listening');
try{
 await isolatedStudio(process.argv[2],async({open,close})=>{
  let {page}=await open();
  const adv=(name,...args)=>page.evaluate(([n,a])=>window.desktop.advanced.call(n,a),[name,args]);
  const button=name=>page.getByRole('button',{name,exact:true});
  const url='http://127.0.0.1:'+server.address().port;
  await page.getByRole('group',{name:'Modo de trabalho'}).getByRole('button',{name:'Avançado',exact:true}).click();
  await page.locator('.sidebar-utilities').getByRole('button',{name:'Configurações',exact:true}).click();
  await button('Privacidade / Fingerprint').click();
  await button('+ Criar minha predefinição').click();
  await page.getByPlaceholder('Ex.: Meu padrão de perfis').fill('QA Canvas');
  await button('Tudo Off').click();
  await page.getByLabel(/Canvas 2D/).selectOption('block');
  await button('Salvar minha predefinição').click();
  const defaults=page.getByLabel('Predefinição padrão de privacidade');
  await defaults.selectOption({label:'QA Canvas (personalizada)'});
  const key=await defaults.inputValue();
  await adv('salvarConfig',{conferirIp:false,testarProxyAntes:false,limparRamAuto:false,aberturasSimultaneas:2});
  await close();({page}=await open());
  await page.getByRole('navigation',{name:'Navegação principal'}).getByRole('button',{name:'Perfis',exact:true}).click();
  await page.locator('.advanced-page').getByRole('button',{name:'Criar em massa',exact:true}).click();
  const form=page.getByRole('dialog',{name:'Criar perfis em massa'});
  await until(async function presetRestaurado(){return await form.getByLabel('Privacidade do perfil').inputValue()===key;});
  await form.getByLabel('Quantidade de perfis').fill('2');
  await form.getByLabel('Nome base').fill('QA recarga');
  await form.getByLabel('Site ao abrir',{exact:true}).fill(url+'/0');
  await form.getByRole('button',{name:'Criar 2 perfis',exact:true}).click();
  await form.getByRole('button',{name:'Fechar',exact:true}).waitFor();
  await form.getByRole('button',{name:'Ir para Ao vivo',exact:true}).click();
  await page.getByRole('heading',{name:'Ao vivo',exact:true}).waitFor();
  const ids=(await adv('listarPerfis')).map(p=>p.id);
  assert.equal(ids.length,2);
  for(const [i,id] of ids.entries())await adv('definirSite',id,url+'/'+i);
  await adv('listarPerfis');
  await adv('abrirPerfis',ids);
  const count=i=>visits.get('/proof/'+i+'/SecurityError')??0;
  await until(function canvasBloqueado(){return count(0)>0&&count(1)>0;},60000);
  const before=ids.map((_,i)=>count(i));
  const slots=(await adv('estado')).navegadores;
  for(const [i,id] of ids.entries()) await adv('ajustarCronometros',[slots.find(n=>n.perfilId===id).slot],'f5',{modo:i?'aleatorio':'fixo',minutos:1,de:1,ate:2});
  await until(function recargaRenderizada(){return ids.every((_,i)=>count(i)>before[i]);},160000);
  const state=await adv('estado');
  assert.ok(state.navegadores.length===2 && state.navegadores.every(n=>n.status==='ok'&&n.quedas===0));
  await adv('encerrarTodos');
  console.log('Windows: predefinição restaurada após reinício, botão Ao vivo abriu o painel e duas páginas com Canvas bloqueado recarregaram por F5 fixo e aleatório.');
 });
}finally{server.closeAllConnections();await new Promise(done=>server.close(done));}
