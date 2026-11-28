import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {isIP} from 'node:net';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {isolatedStudio} from './isolated-studio.mjs';

// Windows acceptance for the reported 10-profile regression. Uses the installed
// approved Chromium 160, new QA catalogues and a local page. No user profile is read.
assert.equal(process.platform,'win32','Execute este ensaio no Windows.');
const executable=process.argv[2];
assert.ok(executable,'Informe o caminho do executável Studio instalado.');
const controlRun=process.argv.includes('--control-one')||process.argv.includes('--control-ten');
const count=process.argv.includes('--control-one')?1:10;
const publicIpEnabled=process.env.STUDIO_QA_PUBLIC_IP==='1';
const {version}=JSON.parse(await readFile('package.json','utf8'));
const reportDir=resolve('test-results/advanced-batch-'+version,publicIpEnabled?'public-ip':'local',new Date().toISOString().replace(/[:.]/g,'-'));
await mkdir(reportDir,{recursive:true});
const requests=[];
const server=createServer((req,res)=>{
  requests.push({path:req.url,at:Date.now()});
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
  res.end('<!doctype html><title>Ensaio local de dez perfis</title><h1>Perfil em execução</h1><script>localStorage.setItem("studio-batch","persistente");fetch("/executado?webdriver="+navigator.webdriver);</script>');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const run=promisify(execFile);
async function windowsBrowsers(catalog) {
  const script = `
    $list = @(Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object {
      $_.CommandLine -and $_.CommandLine.IndexOf($env:QA_ADVANCED,[StringComparison]::OrdinalIgnoreCase) -ge 0 -and $_.CommandLine -notmatch ' --type='
    } | ForEach-Object {
      $p = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue
      if ($p) { [pscustomobject]@{pid=$p.Id;window=($p.MainWindowHandle -ne 0);exe=$p.Path;version=$p.MainModule.FileVersionInfo.ProductVersion;keepActive=($_.CommandLine.Contains('--disable-background-timer-throttling') -and $_.CommandLine.Contains('--disable-renderer-backgrounding') -and $_.CommandLine.Contains('--disable-backgrounding-occluded-windows'))} }
    })
    ConvertTo-Json -InputObject $list -Compress
  `;
  const {stdout}=await run('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{
    windowsHide:true,timeout:20000,env:{...process.env,QA_ADVANCED:join(catalog,'workspaces','advanced')}
  });
  return JSON.parse(stdout.trim());
}

async function verifyInstalledForms(page) {
  const modes=page.getByRole('group',{name:'Modo de trabalho'});
  await modes.getByRole('button',{name:'Avançado',exact:true}).click();
  const surface=page.locator('.advanced-page');
  await surface.getByRole('button',{name:'Criar em massa',exact:true}).click();
  const form=page.getByRole('dialog',{name:'Criar perfis em massa'});
  const site=form.getByLabel('Site ao abrir',{exact:true});
  await site.fill('endereco-incompleto');
  await form.getByRole('button',{name:/^Criar(?: e abrir)? 10 perfis$/}).click();
  await form.getByText(/A criação não começou/).first().waitFor();
  assert.equal((await page.evaluate(()=>window.desktop.advancedProfiles.list())).length,0);
  const expected='https://www.google.com.br/';
  await site.fill('www.google.com.br');await site.press('Tab');assert.equal(await site.inputValue(),expected);
  await form.getByRole('checkbox',{name:'Abrir também uma 2ª aba com outro link',exact:true}).check();
  const second=form.getByLabel('Segunda página inicial',{exact:true});
  await second.fill('example.org');await second.press('Tab');assert.equal(await second.inputValue(),'https://example.org/');
  await form.getByLabel('Nome do favorito',{exact:true}).fill('QA URL');
  await form.getByRole('button',{name:'Salvar link e configuração',exact:true}).click();
  await form.getByText('Link e configuração salvos.',{exact:true}).waitFor();
  const fav=(await page.evaluate(()=>window.desktop.advanced.call('listarFavoritosPerfis',[]))).find(f=>f.nome==='QA URL');
  assert.equal(fav.site,expected);assert.equal(fav.configuracao.site2,'https://example.org/');
  await form.getByRole('button',{name:'Cancelar',exact:true}).click();
  await page.locator('.sidebar-utilities').getByRole('button',{name:'Configurações',exact:true}).click();
  await surface.getByRole('button',{name:'Execução',exact:true}).click();
  const setting=surface.getByLabel('Site ao abrir os navegadores',{exact:true});
  await setting.fill('www.google.com.br');await setting.press('Tab');
  let saved;
  for(let i=0;i<40;i++){
    saved=(await page.evaluate(()=>window.desktop.advanced.call('obterConfig',[]))).siteInicial;
    if(saved===expected)break;
    await wait(100);
  }
  assert.equal(saved,expected);
  await modes.getByRole('button',{name:'Normal',exact:true}).click();
}
function privateText(text) {
  return text.replaceAll(process.env.USERPROFILE,'<usuario>')
    .replace(/(?:\d{1,3}\.){3}\d{1,3}/g,s=>isIP(s)?'<ip>':s)
    .replace(/[\da-f:]*:[\da-f:]+/gi,s=>isIP(s)?'<ip>':s);
}

const snapshots=[];
const report={scope:'Windows installed application and its approved native Chromium; isolated synthetic catalogues.',
  publicIpEnabled,created:0,snapshots,requests,success:false};
try{
  await isolatedStudio(executable,async({open})=>{
    const {page,catalog}=await open();
    try{
    report.version=await page.evaluate(async()=> (await window.desktop.studio.updateStatus()).current);
    assert.equal(report.version,version,'O executável em teste precisa corresponder à versão da fonte.');
    if(!publicIpEnabled && !controlRun){await verifyInstalledForms(page);report.installedForms=true;}
    await page.evaluate(async ({site,publicIp})=>{
      await window.desktop.advanced.call('salvarConfig',[{siteInicial:site,conferirIp:publicIp,
        usarListaDeProxies:false,testarProxyAntes:false,aberturasSimultaneas:2,intervaloEntreAberturasMs:1500,
        limitadorRam:false,limparRamAuto:false,reabrirSeCair:true,tentativasReabrir:3,manterAtivas:true}]);
    },{site:`http://127.0.0.1:${server.address().port}/`,publicIp:report.publicIpEnabled});
    const created=await page.evaluate(async ([site,count])=>window.desktop.advanced.call('criarEmMassa',[{
      quantidade:count,nomeBase:'Ensaio local',comecarDe:1,modoProxy:'nenhum',tipoProxy:'http',etiqueta:'QA-041',
      sistema:'windows',site,site2:site+'segunda',abrirAoCriar:true,tempoAberto:{modo:'sem-limite',minutos:10,de:5,ate:15},
      recarregar:{modo:'sem-limite',minutos:10,de:5,ate:15},cookies:'desligado'
    }]),[`http://127.0.0.1:${server.address().port}/`,count]);
    report.created=created.feitos;
    assert.equal(created.feitos,count);assert.deepEqual(created.erros,[]);
    const record=async()=>{
      const value=await page.evaluate(async()=>({state:await window.desktop.advanced.call('estado',[]),
        profiles:await window.desktop.advancedProfiles.list(),counts:await window.desktop.workspace.running()}));
      const sample={at:Date.now(),normal:value.counts.normal,advanced:value.counts.advanced,
        ipConfirmed:value.state.navegadores.filter(p=>p.ip).length,open:value.profiles.filter(p=>p.open).length,
        profiles:value.state.navegadores.map(p=>({id:p.perfilId,status:p.status,quedas:p.quedas,fechaEm:p.fechaEm,erro:p.erro}))};
      snapshots.push(sample);return sample;
    };
    const deadline=Date.now()+240_000;
    while(Date.now()<deadline){
      const sample=await record();
      if(sample.profiles.some(p=>p.status==='erro'))throw Error('Um perfil terminou em erro; consulte o relatório do ensaio.');
      if(sample.open===count && sample.profiles.filter(p=>p.status==='ok').length===count)break;
      await wait(500);
    }
    const complete=await record();
    assert.equal(complete.open,count,'Os dez perfis não permaneceram abertos.');
    assert.equal(complete.profiles.filter(p=>p.status==='ok').length,count);
    assert.ok(requests.filter(r=>r.path.startsWith('/executado?webdriver=')).length>=count);
    const slot=await page.evaluate(async()=> (await window.desktop.advanced.call('estado',[])).navegadores[0].slot);
    const tabs=()=>page.evaluate(slot=>window.desktop.advanced.call('abasNavegador',[slot]),slot);
    const openedTabs=await tabs();
    const second=openedTabs.find(tab=>tab.url.endsWith('/segunda'));
    const first=openedTabs.find(tab=>tab.url===`http://127.0.0.1:${server.address().port}/`);
    assert.ok(first && second,'As duas páginas locais precisam estar abertas.');
    for(const tab of [second,first]){
      await page.evaluate(([slot,index])=>window.desktop.advanced.call('escolherAba',[slot,index]),[slot,tab.indice]);
      assert.equal((await tabs()).find(item=>item.ativa)?.url,tab.url);
    }
    report.tabsVerified=true;
    const nativeStart=await windowsBrowsers(catalog);
    report.windowsStart=nativeStart;
    assert.ok(nativeStart.every(p=>p.keepActive),'Política nativa de segundo plano ausente.');
    assert.equal(nativeStart.length,count,'O Windows não confirmou os dez processos principais.');
    assert.equal(nativeStart.filter(p=>p.window).length,count,'O Windows não confirmou as dez janelas.');
    if(controlRun){
      const pids=new Set(nativeStart.map(p=>p.pid));
      const {stdout}=await run('netstat.exe',['-ano'],{windowsHide:true});
      const listeners=stdout.split(/\r?\n/).map(l=>l.trim().split(/\s+/)).filter(
        ([proto,,remote,,owner])=>proto==='TCP' && pids.has(Number(owner)) && ['0.0.0.0:0','[::]:0'].includes(remote));
      assert.ok(listeners.every(([,addr])=>addr.startsWith('127.0.0.1:')));
      report.uniqueListeners=new Set(listeners.map(([,addr])=>addr)).size;
      assert.equal(report.uniqueListeners,count);
      assert.equal(new Set(listeners.map(row=>row[4])).size,count);
      report.webdriver=[...new Set(requests.filter(r=>r.path.startsWith('/executado?webdriver=')).map(r=>r.path.split('=').pop()))];
    }
    // Observe beyond several scheduler ticks; this is bounded acceptance, not a
    // claim about hours of uptime or every Windows/driver configuration.
    for(let n=0;n<(controlRun?5:30);n++){
      await wait(1000);const sample=await record();
      assert.equal(sample.open,count,'Um perfil fechou durante a observação.');
      assert.ok(sample.profiles.every(p=>p.status==='ok'&&p.quedas===0&&!p.fechaEm),'Fechamento, recuperação ou temporizador inesperado.');
    }
    if(!controlRun){
      const normal=await page.evaluate(()=>window.desktop.profiles.create({name:'Normal durante lote',group:'QA-041',home:'',engine:'privacy160'}));
      await page.evaluate(id=>window.desktop.profiles.openNormal(id),normal);
      assert.equal((await record()).advanced,count);
      await page.evaluate(id=>window.desktop.profiles.close(id),normal);
      assert.equal((await record()).advanced,count);
      const afterNormal=await record();
      assert.equal(afterNormal.normal,0);
      assert.equal(afterNormal.open,count);
      report.ipConfirmed=afterNormal.ipConfirmed;
    }
    const nativeEnd=await windowsBrowsers(catalog);
    report.windowsEnd=nativeEnd;
    assert.deepEqual(nativeEnd.filter(p=>p.window).map(p=>p.pid).sort(),nativeStart.map(p=>p.pid).sort());
    await page.evaluate(()=>window.desktop.advanced.call('encerrarTodos',[]));
    assert.equal((await record()).advanced,0);
    let remaining=await windowsBrowsers(catalog);
    const stopDeadline=Date.now()+15000;
    while(remaining.length && Date.now()<stopDeadline){
      await wait(250);
      remaining=await windowsBrowsers(catalog);
    }
    assert.equal(remaining.length,0,'Ainda há processos principais do lote no Windows.');
    report.success=true;
    }finally{
      if(!report.success) report.windowsAtFailure=await windowsBrowsers(catalog).catch(()=>null);
      report.logs=await page.evaluate(()=>window.desktop.advanced.call('textoDosLogs',[])).catch(()=> 'Os logs do aplicativo ficaram indisponíveis antes do encerramento.');
      // Preserve the first lifecycle evidence before the helper removes its own
      // synthetic catalog. The UI log alone does not explain a CDP disconnect.
      try{
        const events=await readFile(join(catalog,'eventos.jsonl'));
        await writeFile(join(reportDir,'eventos.jsonl'),privateText(events.toString('utf8')));
        report.runtimeEventsCaptured=true;
      }catch(error){report.runtimeEventsCaptured=false;report.runtimeEventsError=String(error.code??error.message);}
    }
  });
}catch(error){report.error=error instanceof Error?error.message:String(error);throw error;}
finally{
  await writeFile(join(reportDir,'resultado.json'),JSON.stringify(report,(key,value)=>typeof value==='string' && ['logs','erro','error'].includes(key)?privateText(value):value,2)+'\n');
  await new Promise(resolve=>server.close(resolve));
}
console.log(JSON.stringify({success:report.success,created:report.created,publicIpEnabled:report.publicIpEnabled,report:reportDir}));
