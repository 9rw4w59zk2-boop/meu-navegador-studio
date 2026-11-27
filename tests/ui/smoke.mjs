import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdir,copyFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,basename} from 'node:path';
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
import {advancedFixture,installAdvancedMock} from './fixture.mjs';
import {installNormalMock} from './normal-fixture.mjs';

// This suite tests the real React bundle with synthetic service responses.
// Native processes, external accounts, Windows installs and actual storage isolation
// require the separate Windows release checks; they are not claimed here.
const temporary=await mkdtemp(join(tmpdir(),'studio-ui-'));
const artifacts=resolve(process.env.STUDIO_UI_OUTPUT||'test-results/ui');
const {version}=JSON.parse(await readFile('package.json','utf8'));
const pages=[];
let server,browser;
try{
  await mkdir(artifacts,{recursive:true});
  await build({entryPoints:['src/renderer/index.tsx'],bundle:true,platform:'browser',outfile:join(temporary,'ui.js'),jsx:'automatic',minify:false,define:{'process.env.NODE_ENV':'"production"'}});
  for(const file of ['index.html','style.css','workspace.css'])await copyFile(`src/renderer/${file}`,join(temporary,file));
  await copyFile('resources/branding/Meu-Navegador.ico',join(temporary,'Meu-Navegador.ico'));
  const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.ico':'image/x-icon'};
  server=createServer(async(req,res)=>{
    const name=basename(new URL(req.url,'http://localhost').pathname)||'index.html';
    if(!['index.html','ui.js','ui.css','style.css','workspace.css','Meu-Navegador.ico'].includes(name)){res.writeHead(404);res.end();return;}
    try{res.writeHead(200,{'Content-Type':mime[name.slice(name.lastIndexOf('.'))],
      'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob: studio-media:; media-src blob: studio-media:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"});res.end(await readFile(join(temporary,name)));}
    catch{res.writeHead(500);res.end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin=`http://127.0.0.1:${server.address().port}`;
  browser=await chromium.launch({executablePath:process.env.STUDIO_UI_CHROMIUM||undefined,headless:true,chromiumSandbox:true,
    args:['--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const context=await browser.newContext({viewport:{width:1440,height:960},locale:'pt-BR'});
  await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const fixtureWithVersion={...advancedFixture,versao:version,estadoAtualizacao:{...advancedFixture.estadoAtualizacao,versaoAtual:version}};
  await context.addInitScript({content:`(${installNormalMock.toString()})(${JSON.stringify(version)});(${installAdvancedMock.toString()})(${JSON.stringify(fixtureWithVersion)});`});
  const page=await context.newPage();page.setDefaultTimeout(12000);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.goto(origin+'/index.html');
  const modes=page.getByRole('group',{name:'Modo de trabalho'});
  const nav=page.getByRole('navigation',{name:'Navegação principal'});
  await page.getByRole('row',{name:'Trabalho',exact:true}).waitFor();
  assert.equal(await nav.getByRole('button').count(),4);
  assert.equal(await modes.getByRole('button',{name:'Normal',exact:true}).getAttribute('aria-pressed'),'true');
  await page.screenshot({path:join(artifacts,'normal.png')});
  const advancedNav=[['Perfis','Perfis'],['Favoritos','Favoritos'],['Ao vivo','Ao vivo'],['Janelas','Organizador de janelas'],['Proxies','Proxies'],['Criar imagens','Criar imagens'],['Animar','Animar'],['Galeria','Galeria'],['Prompts','Prompts'],['Lives · OBS','Lives'],['Lives VPS','Lives VPS'],['Computadores','Computadores'],['Hardware','Hardware'],['Sugestões','Sugestões'],['Logs','Logs']];
  await modes.getByRole('button',{name:'Avançado',exact:true}).click();
  await page.locator('.advanced-workspace').waitFor();
  for(const [label,heading]of advancedNav){
    const group=nav.locator('details').filter({has:page.locator('button').filter({hasText:new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}$`)})});
    if(await group.count()&&!(await group.getAttribute('open')!==null))await group.locator('summary').click();
    await nav.getByRole('button',{name:label,exact:true}).click();
    const surface=page.locator('.advanced-page');
    await surface.getByRole('heading',{name:heading,exact:true,level:1}).waitFor();
    await page.waitForFunction(()=>!document.querySelector('.advanced-page [role="status"]')?.textContent?.includes('Abrindo a central'));
    if(heading)assert.equal((await surface.locator('h1').first().innerText()).trim(),heading);
    assert.equal(await surface.getByRole('heading',{name:'Não foi possível exibir esta seção'}).count(),0,`Error boundary: ${label}`);
    const alerts=await page.locator('.advanced-workspace > [role="alert"]').allTextContents();
    assert.deepEqual(alerts,[],`Advanced action failure on ${label}`);
    pages.push({section:label,heading:(await surface.locator('h1').first().innerText()).trim()});
  }
  for(const label of ['Configurações','Atualizações']){
    await page.locator('.sidebar-utilities').getByRole('button',{name:label,exact:true}).click();
    await page.locator('.advanced-page h1').first().waitFor();
    pages.push({section:label,heading:(await page.locator('.advanced-page h1').first().innerText()).trim()});
  }
  // Exercise the lazy settings route and a real form with stateful mock transport.
  await page.locator('.sidebar-utilities').getByRole('button',{name:'Configurações',exact:true}).click();
  const advancedPage=page.locator('.advanced-page');
  await advancedPage.getByRole('button',{name:'ComfyUI',exact:true}).click();
  await advancedPage.getByRole('heading',{name:'Conexão com o ComfyUI',exact:true}).waitFor();
  await advancedPage.getByLabel('Informar ou alterar token de acesso ao ComfyUI',{exact:true}).check();
  await advancedPage.getByLabel(/^Token Bearer/).fill('synthetic-ui-token');
  await advancedPage.getByLabel(/^Endereço \(deixe vazio/).fill('https://comfy.example.test/');
  await advancedPage.getByRole('button',{name:'Conectar',exact:true}).click();
  await page.waitForFunction(()=>window.__advancedFixture.calls.some(c=>c.name==='iaConectar'));
  assert.deepEqual(await page.evaluate(()=>window.__advancedFixture.calls.filter(c=>c.name==='iaConectar').at(-1).args),['https://comfy.example.test/','synthetic-ui-token']);
  assert.equal(await advancedPage.getByLabel(/^Token Bearer/).count(),0,'token draft should disappear after the successful explicit connection');
  await page.screenshot({path:join(artifacts,'advanced-comfy.png')});
  await advancedPage.getByRole('button',{name:'Execução',exact:true}).click();
  const initialSite=advancedPage.getByLabel('Site ao abrir os navegadores',{exact:true});
  const beforeUrl=await page.evaluate(()=>window.__advancedFixture.calls.filter(c=>c.name==='salvarConfig').length);
  await initialSite.fill('https://exam');
  assert.equal(await page.evaluate(()=>window.__advancedFixture.calls.filter(c=>c.name==='salvarConfig').length),beforeUrl,'partial URL should not be persisted while typing');
  await initialSite.fill('https://example.org/');
  await initialSite.press('Tab');
  await page.waitForFunction(()=>window.__advancedFixture.data.obterConfig.siteInicial==='https://example.org/');
  await initialSite.fill('endereco-incompleto');
  await initialSite.press('Tab');
  assert.equal(await initialSite.getAttribute('aria-invalid'),'true');
  assert.equal(await page.evaluate(()=>window.__advancedFixture.data.obterConfig.siteInicial),'https://example.org/');
  await initialSite.fill('https://example.com/');await initialSite.press('Tab');
  await initialSite.fill('www.google.com.br');
  assert.equal(await initialSite.inputValue(),'www.google.com.br','site input must not rewrite while typing');
  await initialSite.press('Tab');
  await page.waitForFunction(()=>window.__advancedFixture.data.obterConfig.siteInicial==='https://www.google.com.br/');
  await advancedPage.getByRole('button',{name:'Geral',exact:true}).click();
  const deleteTag=advancedPage.getByLabel('Etiqueta exata dos perfis a apagar',{exact:true});
  const deleteOnExit=advancedPage.getByRole('button',{name:'Apagar perfis com etiqueta ao sair',exact:true});
  await deleteTag.fill('');await deleteTag.press('Tab');await deleteOnExit.click();
  assert.equal(await deleteTag.getAttribute('aria-invalid'),'true');
  assert.equal(await page.evaluate(()=>window.__advancedFixture.data.obterConfig.apagarAoSair),false,'Empty label must not activate automatic deletion');
  await deleteTag.fill('Ensaio sintético');await deleteTag.press('Tab');await deleteOnExit.click();
  const deletionConfirmation=page.locator('.advanced-workspace').getByRole('dialog',{name:'Confirmar',exact:true});
  assert.match(await deletionConfirmation.innerText(),/etiqueta exata "Ensaio sintético"/);
  await deletionConfirmation.getByRole('button',{name:'Confirmar',exact:true}).click();
  await page.waitForFunction(()=>window.__advancedFixture.data.obterConfig.apagarAoSair===true);
  await deleteTag.fill('');await deleteTag.press('Tab');
  assert.equal(await deleteTag.getAttribute('aria-invalid'),'true');
  assert.equal(await page.evaluate(()=>window.__advancedFixture.data.obterConfig.etiquetaApagarAoSair),'Ensaio sintético','Enabled deletion must retain the saved nonempty label');
  await deleteOnExit.click();
  await page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;canvas.getContext('2d').fillRect(0,0,320,180);
    window.__advancedFixture.data.galeria=[{arquivo:'legacy:preview.png',url:canvas.toDataURL(),midia:'imagem',quando:Date.now(),somenteLeitura:true,prompt:'Imagem legada sintética'}];
    window.__advancedFixture.data.miniaturaGrande=canvas.toDataURL('image/jpeg').split(',')[1];
    window.__advancedFixture.data.clicarNavegador=null;
  });
  await nav.getByRole('button',{name:'Galeria',exact:true}).click();
  await advancedPage.locator('.galeria-item').first().click();
  const legacyGallery=page.locator('.advanced-workspace').getByRole('dialog',{name:'Resultado',exact:true});
  assert.equal(await legacyGallery.getByRole('button',{name:'Apagar',exact:true}).isDisabled(),true);
  assert.equal(await legacyGallery.getByRole('button',{name:'Mostrar na pasta',exact:true}).isEnabled(),true);
  await page.keyboard.press('Escape');
  await nav.getByRole('button',{name:'Ao vivo',exact:true}).click();
  await advancedPage.getByRole('button',{name:'Ver Pesquisa 01 em tela grande',exact:true}).click();
  const liveView=page.locator('.advanced-workspace').getByRole('dialog',{name:'#1 · Pesquisa 01',exact:true});
  const liveImage=liveView.getByRole('img',{name:'Tela do navegador Pesquisa 01',exact:true});
  await liveImage.dblclick();
  await page.waitForFunction(()=>window.__advancedFixture.calls.some(c=>c.name==='clicarNavegador'));
  await page.waitForTimeout(550);
  const doubleClicks=await page.evaluate(()=>window.__advancedFixture.calls.filter(c=>c.name==='clicarNavegador'));
  assert.equal(doubleClicks.length,1,'One double click must produce exactly one remote command');
  assert.equal(doubleClicks[0].args.at(-1),true);
  await liveImage.click();await page.keyboard.press('Escape');await page.waitForTimeout(550);
  assert.equal(await page.evaluate(()=>window.__advancedFixture.calls.filter(c=>c.name==='clicarNavegador').length),1,'Closing the live view must cancel a pending single click');
  await nav.getByRole('button',{name:'Perfis',exact:true}).click();
  const openOtherGroups=nav.locator('details[open]').filter({hasNot:page.locator('button[aria-current="page"]')}).locator('summary');
  while(await openOtherGroups.count())await openOtherGroups.first().click();
  await page.screenshot({path:join(artifacts,'advanced.png')});
  const advancedState=await page.evaluate(()=>structuredClone(window.__advancedFixture.data.estado));
  await advancedPage.getByRole('button',{name:'Criar em massa',exact:true}).click();
  const advancedEditor=page.locator('.advanced-workspace').getByRole('dialog',{name:'Criar perfis em massa',exact:true});
  await advancedEditor.getByLabel('Quantidade de perfis',{exact:true}).fill('3');
  await advancedEditor.getByLabel('Nome base',{exact:true}).fill('Rotina preservada');
  await advancedEditor.getByRole('radio',{name:'Sem proxy',exact:true}).check();
  assert.equal(await advancedEditor.getByLabel('Sistema do navegador',{exact:true}).inputValue(),'windows');
  assert.equal(await advancedEditor.getByLabel('Sistema do navegador',{exact:true}).locator('option[value="macos"]').isDisabled(),true);
  await advancedEditor.locator('input[name="tempoAberto"]').nth(2).check();
  await advancedEditor.getByLabel('Mínimo em minutos',{exact:true}).fill('5');
  await advancedEditor.getByLabel('Máximo em minutos',{exact:true}).fill('10');
  await advancedEditor.locator('input[name="recarregar"]').nth(1).check();
  await advancedEditor.getByLabel(/^A cada quantos minutos/).fill('2');
  await advancedEditor.getByLabel('Fim do ciclo',{exact:true}).selectOption('fechar-programa');
  await advancedEditor.getByLabel('Duração em horas',{exact:true}).fill('2');
  await advancedEditor.evaluate(node=>node.scrollTo(0,0));
  await page.screenshot({path:join(artifacts,'advanced-create.png')});
  // Simulate the real workspace event while Advanced still has an open modal.
  await page.evaluate(()=>window.desktop.workspace.select('normal'));
  await page.getByRole('heading',{name:'Seus perfis',exact:true}).waitFor();
  assert.equal(await page.locator('.advanced-workspace [role="dialog"]').count(),1,'Advanced draft must stay mounted');
  assert.equal(await page.locator('.advanced-workspace [role="dialog"]').isVisible(),false);
  const hiddenEscapeUnconsumed=await page.evaluate(()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));
  assert.equal(hiddenEscapeUnconsumed,true,'Hidden Advanced modal must not consume Normal Escape');
  assert.equal(await page.locator('.advanced-workspace [role="dialog"]').count(),1,'Hidden Escape must not close the Advanced draft');
  await page.getByRole('button',{name:'Novo perfil',exact:true}).click();
  const editor=page.getByRole('dialog');
  await editor.getByLabel('Nome do perfil',{exact:true}).fill('Perfil criado no Normal');
  await editor.getByLabel('Site inicial (opcional)',{exact:true}).fill('https://example.com/');
  await editor.getByRole('button',{name:'Criar',exact:true}).click();
  const row=page.getByRole('row',{name:'Perfil criado no Normal',exact:true});await row.waitFor();
  await row.getByRole('button',{name:'Abrir',exact:true}).click();
  await row.getByRole('button',{name:'Fechar',exact:true}).click();
  await row.getByRole('button',{name:'Editar',exact:true}).click();
  await editor.getByLabel('Nome do perfil',{exact:true}).fill('Perfil pessoal editado');
  await editor.getByRole('button',{name:'Salvar perfil',exact:true}).click();
  await page.getByRole('row',{name:'Perfil pessoal editado',exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.__advancedFixture.data.estado),advancedState,'Normal CRUD changed the advanced view model');
  const advancedCalls=await page.evaluate(()=>window.__advancedFixture.calls);
  assert.ok(!advancedCalls.some(call=>['fecharTodos','fecharNavegador','parar','pausar','encerrarRotina','encerrarTodos','encerrar','cancelarCiclo'].includes(call.name)),'Mode switch must never send a stop command');
  await modes.getByRole('button',{name:'Avançado',exact:true}).click();
  await advancedEditor.waitFor();
  assert.equal(await advancedEditor.getByLabel('Nome base',{exact:true}).inputValue(),'Rotina preservada');
  assert.equal(await advancedEditor.getByLabel('Quantidade de perfis',{exact:true}).inputValue(),'3');
  await page.keyboard.press('Escape');
  await advancedEditor.waitFor({state:'hidden'});
  const normalCount=await page.evaluate(()=>window.__normalFixture.profiles.length);
  await page.keyboard.press('Control+n');
  assert.equal(await page.locator('.profile-editor:visible').count(),0,'Normal shortcut escaped into Advanced');
  assert.equal(await page.evaluate(()=>window.__normalFixture.profiles.length),normalCount);
  await advancedPage.getByRole('button',{name:'Criar em massa',exact:true}).click();
  const batchSite=advancedEditor.getByLabel('Site ao abrir',{exact:true});
  await batchSite.fill('javascript:alert(1)');
  await advancedEditor.getByRole('button',{name:'Criar 10 perfis',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.__advancedFixture.calls.filter(c=>c.name==='criarEmMassa').length),0,'invalid URL must not start a batch');
  assert.match(await advancedEditor.innerText(),/A criação não começou/);
  assert.doesNotMatch(await advancedEditor.innerText(),/Pronto!|1 falharam|Lote concluído/);
  await batchSite.fill('www.google.com.br');
  assert.equal(await batchSite.inputValue(),'www.google.com.br');
  await batchSite.press('Tab');assert.equal(await batchSite.inputValue(),'https://www.google.com.br/');
  await advancedEditor.getByRole('checkbox',{name:'Abrir também uma 2ª aba com outro link',exact:true}).check();
  await advancedEditor.getByLabel('Segunda página inicial',{exact:true}).fill('http://127.0.0.1:8787/ready');
  await page.evaluate(()=>window.__advancedFixture.data.creationError='Pré-requisito sintético indisponível.');
  await advancedEditor.getByRole('button',{name:'Criar 10 perfis',exact:true}).click();
  await advancedEditor.getByText(/Não foi possível concluir a solicitação de criação/).waitFor();
  assert.doesNotMatch(await advancedEditor.innerText(),/Pronto!|1 falharam|1 perfis com erro|Lote concluído/,'prerequisite rejection is not a failed profile');
  await page.evaluate(()=>delete window.__advancedFixture.data.creationError);
  await advancedEditor.getByRole('button',{name:'Criar 10 perfis',exact:true}).click();
  await advancedEditor.getByText('Lote concluído',{exact:true}).waitFor();
  assert.match(await advancedEditor.innerText(),/10 de 10 processados · 10 criados/);
  const batchRequest=await page.evaluate(()=>window.__advancedFixture.calls.filter(c=>c.name==='criarEmMassa').at(-1).args[0]);
  assert.equal(batchRequest.site,'https://www.google.com.br/');assert.equal(batchRequest.site2,'http://127.0.0.1:8787/ready');
  await page.screenshot({path:join(artifacts,'advanced-creation-result.png')});
  await page.keyboard.press('Escape');await advancedEditor.waitFor({state:'hidden'});
  // Start a batch on a different target than the live monitor currently follows.
  await page.evaluate(()=>{
    const {data,emit}=window.__advancedFixture;
    data.rede={...data.rede,papel:'principal',conectado:true,alvoAtivoId:'a',pcs:[
      {id:'a',apelido:'Máquina A',conectado:true},{id:'b',apelido:'Máquina B',conectado:true}]};
    data.iniciarCriacaoNoPc=true;
    emit('rede',data.rede);
  });
  await page.locator('.advanced-page').getByRole('button',{name:'Criar em massa',exact:true}).click();
  await advancedEditor.getByRole('radio',{name:/Máquina B/}).check();
  await advancedEditor.getByRole('button',{name:'Criar 10 perfis',exact:true}).click();
  await advancedEditor.getByRole('button',{name:'Fechar',exact:true}).waitFor();
  assert.ok(await advancedEditor.getByRole('radio',{name:/Máquina A/}).isDisabled());
  await advancedEditor.getByRole('button',{name:'Ir para Ao vivo'}).click();
  await page.getByRole('heading',{name:'Ao vivo',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.__advancedFixture.calls.filter(c=>c.name==='iniciarCriacaoNoPc').at(-1).args[0]),'b');
  assert.equal(await page.evaluate(()=>window.__advancedFixture.data.rede.alvoAtivoId),'b');
  for(const size of [{width:1200,height:800},{width:960,height:720}]){
    await page.setViewportSize(size);
    assert.ok(await modes.getByRole('button',{name:'Normal',exact:true}).isVisible());
    const bounds=await page.locator('.sidebar').boundingBox();
    assert.ok(bounds.x>=0&&bounds.x+bounds.width<=size.width);
  }
  assert.deepEqual(errors,[],'Browser console or uncaught errors');
  const report={scope:'Synthetic renderer integration; no claim of Windows or external-service verification',version,sections:pages,normalCrud:true,modeSwitchPreservesAdvanced:true,normalShortcutScoped:true,advancedHiddenModalScoped:true,advancedDraftPreserved:true,comfyTokenForm:true,settingsUrlDraftValidation:true,siteHttpsDefault:true,explicitHttpPreserved:true,invalidSiteNeverStartsBatch:true,batchPrerequisiteFailureHonest:true,batchTenCountHonest:true,deletionRequiresExactLabel:true,legacyGalleryReadOnly:true,liveDoubleClickSingleCommand:true,livePendingClickCancelled:true,consoleErrors:errors,browser:browser.version()};
  await writeFile(join(artifacts,'result.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report,null,2));
}finally{
  await browser?.close();
  if(server)await new Promise(resolve=>server.close(resolve));
  await rm(temporary,{recursive:true,force:true});
}
