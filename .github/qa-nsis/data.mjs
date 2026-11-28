import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readFile, writeFile, mkdir, readdir, stat} from 'node:fs/promises';
import {join, relative} from 'node:path';
import {execFile} from 'node:child_process';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {promisify} from 'node:util';
import {setTimeout as wait} from 'node:timers/promises';
import {DatabaseSync} from 'node:sqlite';

assert.equal(process.env.GITHUB_ACTIONS,'true');
const {chromium,_electron:electron}=createRequire(import.meta.url)(join(process.env.RUNNER_TEMP,'qa-playwright'));
const exec=promisify(execFile);
const exe=process.env.QA_EXE, catalog=join(process.env.LOCALAPPDATA,'Meu Navegador Studio');
const rc='0.4.10-rc.1',upgrade=process.env.QA_SCENARIO==='atualizacao';
const engine=JSON.parse(await readFile('resources/engine-packages/bundled.json'))[0];
const releases=JSON.parse(await readFile('resources/engine-packages/privacy160-releases.json'));
let chrome;
const marker=randomUUID(),presetId=randomUUID();
const setup='Meu-Navegador-Studio-Setup-'+rc+'.exe';
const allowed=new Set(['latest.yml',setup,setup+'.blockmap']);
const server=createServer(async(req,res)=>{
  try{
    const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if(path==='/set')res.setHeader('Set-Cookie','qa='+marker+'; HttpOnly; Max-Age=86400; Path=/; SameSite=Lax');
    if(path==='/cookie')return res.end(String((req.headers.cookie??'').split('; ').includes('qa='+marker)));
    if(!path.startsWith('/feed/'))return res.end('<!doctype html><title>Studio QA</title>');
    const name=path.slice(6);
    if(!allowed.has(name)){res.writeHead(404).end();return;}
    const file=join(process.env.QA_ASSETS,name);
    res.setHeader('Content-Length',(await stat(file)).size);
    createReadStream(file).on('error',()=>res.destroy()).pipe(res);
  }catch{res.writeHead(500).end();}
});
server.listen(0,'127.0.0.1');await once(server,'listening');
const origin='http://127.0.0.1:'+server.address().port;
let app,page;
async function launch(version){
  app=await electron.launch({executablePath:exe,timeout:180000});
  page=await app.firstWindow({timeout:180000});
  await page.getByRole('navigation',{name:'Navegação principal'}).waitFor({timeout:120000});
  const actual=await app.evaluate(({app})=>({version:app.getVersion(),catalog:app.getPath('userData')}));
  assert.equal(actual.version,version);
  const [installed]=JSON.parse(await readFile(join(exe,'..','resources','app','resources','engine-packages','bundled.json')));
  const release=releases.find(item=>item.id===installed);
  assert.ok(release,'Motor instalado fora do manifesto');
  if(version===rc)assert.equal(installed,engine);
  chrome=join(catalog,'managed-engines',installed,'chrome.exe');
  assert.equal(await digest(join(chrome,'..','content.dll')),release.files['content.dll']);
  console.log('Motor instalado e content.dll verificados:',installed);
  assert.equal(actual.catalog.toLowerCase(),catalog.toLowerCase());
}
async function stop(){if(app){await app.close();app=undefined;}}
const profile=(m,...a)=>page.evaluate(([m,a])=>window.desktop.profiles[m](...a),[m,a]);
const advanced=(m,...a)=>page.evaluate(([m,a])=>window.desktop.advanced.call(m,a),[m,a]);
const studio=m=>page.evaluate(m=>window.desktop.studio[m](),m);
async function digest(file){const h=createHash('sha256');for await(const b of createReadStream(file))h.update(b);return h.digest('hex');}
async function cookies(folder,seed){
  const ctx=await chromium.launchPersistentContext(folder,{executablePath:chrome,headless:true,chromiumSandbox:true});
  try{
    const tab=ctx.pages()[0];await tab.goto(origin+(seed?'/set':'/read'));
    if(seed)await tab.evaluate(m=>localStorage.setItem('qa',m),marker);
    assert.equal(await tab.evaluate(()=>localStorage.getItem('qa')),marker);
    assert.equal(await tab.evaluate(()=>fetch('/cookie').then(r=>r.text())),'true');
    const cookie=(await ctx.cookies(origin)).find(x=>x.name==='qa');
    assert.ok(cookie?.httpOnly && cookie.expires>Date.now()/1000);assert.equal(cookie.value,marker);
  }finally{await ctx.close();}
}
async function integrity(){
  let n=0;
  for(const entry of await readdir(catalog,{recursive:true,withFileTypes:true})){
    if(!entry.isFile()||!entry.name.endsWith('.sqlite')||entry.parentPath.includes('managed-engines'))continue;
    const db=new DatabaseSync(join(entry.parentPath,entry.name),{readOnly:true});
    try{assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');n++;}finally{db.close();}
  }
  assert.ok(n>=2);return n;
}
try{
  await launch(upgrade?'0.4.9':rc);
  const id=await profile('create',{name:'QA instalação',group:'QA',engine:'privacy160',home:''});
  const other=await page.evaluate(()=>window.desktop.advancedProfiles.create({name:'QA avançado',group:'QA',engine:'privacy160',home:''}));
  await profile('setIdentity',id,{version:1,mode:'manual',languages:['pt-BR'],webRTC:'inherit',referenceTimeZone:null});
  const identity=await profile('getIdentity',id);
  const ajustes={clientRects:'off',canvas:'off',audio:'off',webglImage:'off',webglMetadata:'off',fontes:'off',graficos:'off',hardware:'off',dnt:'off',cookiesTerceiros:'off',redeLocal:'off',rtc:'route',localizacao:'native'};
  await advanced('salvarConfig',{predefinicoesPrivacidade:[{id:presetId,nome:'QA RC',ajustes}],predefinicaoPrivacidadePadrao:presetId});
  const config=await advanced('obterConfig');
  const folder=join(catalog,'chromium160-profiles',id);
  await mkdir(folder,{recursive:true});const sentinel=join(folder,'qa-preservar.txt');
  await writeFile(sentinel,marker,{flag:'wx'});
  await writeFile(join(process.env.RUNNER_TEMP,'qa-sentinel.txt'),relative(catalog,sentinel));
  await cookies(folder,true);
  await stop();const databases=await integrity();
  await launch(upgrade?'0.4.9':rc);
  if(upgrade){
    // Only this disposable process uses a loopback feed. Exercise production updater
    // download, flush and NSIS invocation. Replace only the native Yes/No interaction.
    await app.evaluate(({dialog},url)=>{
      process.mainModule.require('electron-updater').autoUpdater.setFeedURL({provider:'generic',url});
      const original=dialog.showMessageBox.bind(dialog);
      dialog.showMessageBox=(...args)=>args.at(-1)?.title==='Atualizar Meu Navegador Studio'
        ?Promise.resolve({response:1,checkboxChecked:false}):original(...args);
    },origin+'/feed/');
    let state=await studio('updateCheck');
    for(let t=0;state.status==='checking'&&t<60;t++){await wait(500);state=await studio('updateStatus');}
    assert.equal(state.status,'available');assert.equal(state.next,rc);
    assert.equal((await studio('updateDownload')).status,'ready');
    const file=await app.evaluate(()=>process.mainModule.require('electron-updater').autoUpdater.downloadedUpdateHelper.file);
    assert.equal(await digest(file),process.env.QA_SETUP_SHA??'eebb2ddbcbc83d0b84edba7ccfd7444ac59d5fd9bff7f0aec1c766396be795e1');
    const closed=once(app,'close',{signal:AbortSignal.timeout(180000)});
    const result=await studio('updateInstall');
    assert.equal(result.status,'installing');await closed;app=undefined;
    // Verify actual automatic restart by the updater, then close its window
    // gracefully before reopening under observation to query the migrated state.
    const ps=`$ErrorActionPreference='Stop'
      $until=(Get-Date).AddMinutes(5)
      do {
        $p=Get-Process -Name 'Meu Navegador Studio' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $env:QA_EXE -and $_.MainWindowHandle -ne 0 -and $_.MainModule.FileVersionInfo.FileVersion -eq '0.4.10-rc.1' } | Select-Object -First 1
        if($p){break};Start-Sleep -Milliseconds 500
      } while((Get-Date) -lt $until)
      if(!$p){throw 'Reinício automático da RC não confirmado'}
      if(!$p.CloseMainWindow() -or !$p.WaitForExit(60000)){throw 'Fechamento após atualização não confirmado'}`;
    await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',ps],{timeout:380000});
    console.log('Atualizador da 0.4.9: download por loopback, SHA-256, instalação e reinício da RC confirmados.');
    await launch(rc);
  }
  assert.ok((await profile('list')).some(p=>p.id===id));
  assert.ok((await page.evaluate(()=>window.desktop.advancedProfiles.list())).some(p=>p.id===other));
  assert.deepEqual(await profile('getIdentity',id),identity);
  const current=await advanced('obterConfig');assert.deepEqual(current.predefinicoesPrivacidade,config.predefinicoesPrivacidade);
  assert.equal(current.predefinicaoPrivacidadePadrao,presetId);assert.equal(await readFile(sentinel,'utf8'),marker);
  await cookies(folder,false);await stop();assert.equal(await integrity(),databases);
  const files=[];
  for(const e of await readdir(catalog,{recursive:true,withFileTypes:true})){
    if(!e.isFile())continue;
    const f=join(e.parentPath,e.name);
    if(e.name.endsWith('.sqlite')||f===sentinel||(f.startsWith(folder+'\\')&&(e.name==='Cookies'||e.name==='Preferences'))){
      files.push({file:relative(catalog,f),hash:await digest(f)});
    }
  }
  assert.ok(files.some(x=>x.file.endsWith('\\Cookies')));
  await writeFile(join(process.env.RUNNER_TEMP,'qa-preservation.json'),JSON.stringify(files));
  console.log('PASS: dois UUIDs, identidade, preset padrão, cookie HttpOnly persistente, localStorage, marcador em disco e integridade SQLite.');
}finally{await stop();server.closeAllConnections();await new Promise(r=>server.close(r));}
