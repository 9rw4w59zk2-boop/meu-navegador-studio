import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import yaml from 'js-yaml';
import {createServer} from 'node:http';
import {isolatedStudio} from './isolated-studio.mjs';

assert.equal(process.platform, 'win32');
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const output = process.env.STUDIO_QA_RELEASE_DIR || 'release/studio';
const installer = `Meu-Navegador-Studio-Setup-${version}.exe`;
const manifest = yaml.load(await readFile(join(output, 'latest.yml'), 'utf8'));
assert.equal(manifest.version, version);
assert.equal(manifest.path, installer);
assert.equal(manifest.files.length, 1);
const [asset] = manifest.files;
assert.equal(asset.url, installer);
assert.equal(asset.size, (await stat(join(output, installer))).size);
const hash = createHash('sha512');
for await (const chunk of createReadStream(join(output, installer))) hash.update(chunk);
const digest = hash.digest('base64');
assert.equal(asset.sha512, digest);
assert.equal(manifest.sha512, digest);
const blockmap = JSON.parse(gunzipSync(await readFile(join(output, installer + '.blockmap'))));
assert.ok(blockmap.files.length > 0);
const channel = yaml.load(await readFile(join(output, 'win-unpacked/resources/app-update.yml'), 'utf8'));
assert.equal(channel.provider, 'github');
assert.equal([channel.owner, channel.repo].join('/'), process.env.GITHUB_REPOSITORY||'9rw4w59zk2-boop/meu-navegador-studio');
console.log(`Canal de atualizações e arquivos NSIS validados para ${version}.`);

const localRequests=[];
async function waitForObservation(page, observe, argument, timeout = 90_000) {
  const end = Date.now() + timeout;
  do {
    if (await page.evaluate(observe, argument)) return;
    await new Promise(resolve => setTimeout(resolve, 200));
  } while (Date.now() < end);
  throw new Error('O estado esperado não foi observado no aplicativo instalado.');
}

let confirmFirstScript;
const firstScript=new Promise(resolve=>{confirmFirstScript=resolve;});
const local=createServer((req,res)=>{localRequests.push(req.url);if(req.url==='/executado')confirmFirstScript();res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<!doctype html><title>Studio QA local</title><h1>Perfil Avançado</h1><script>localStorage.setItem("studio-qa","advanced");fetch("/executado");</script>');});
await new Promise(resolve=>local.listen(0,'127.0.0.1',resolve));
try{await isolatedStudio(process.argv[2]||resolve(output,'win-unpacked/Meu Navegador Studio.exe'),async({open,close})=>{
  let {page,application:app,catalog}=await open();
  const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  await nav.waitFor();
  assert.equal(await page.evaluate(async () => (await window.desktop.studio.updateStatus()).current), version);

  const editor = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Novo perfil', exact: true }).click();
  await editor.getByLabel('Nome do perfil').fill('Perfil sintético da Release');
  await editor.getByRole('button', { name: 'Criar', exact: true }).click();
  const profile = page.getByRole('row', { name: 'Perfil sintético da Release', exact: true });
  await profile.getByRole('button', { name: 'Editar', exact: true }).click();
  await editor.getByLabel('Nome do perfil').fill('Perfil sintético editado');
  await editor.getByRole('button', { name: 'Salvar perfil', exact: true }).click();
  await page.getByRole('row', { name: 'Perfil sintético editado', exact: true }).waitFor();
  console.log('Formulários de criação e edição validados no aplicativo empacotado.');

  const normalId=await page.evaluate(async()=>{const rows=await window.desktop.profiles.list();return rows.find(profile=>profile.name==='Perfil sintético editado').id;});
  const advancedId=await page.evaluate(()=>window.desktop.advancedProfiles.create({name:'Perfil avançado independente',group:'QA',home:'',engine:'privacy160'}));
  await page.evaluate(async({id,url})=>{
    await window.desktop.advanced.call('salvarConfig',[{siteInicial:url,conferirIp:false,testarProxyAntes:false,reabrirSeCair:false,usarListaDeProxies:false,limparRamAuto:false,manterAtivas:false}]);
    await window.desktop.advanced.call('listarPerfis',[]);
    await window.desktop.advanced.call('abrirPerfis',[[id]]);
  },{id:advancedId,url:`http://127.0.0.1:${local.address().port}/`});
  await waitForObservation(page,async id=>(await window.desktop.advancedProfiles.list()).some(profile=>profile.id===id&&profile.open),advancedId);
  await waitForObservation(page,async id=>(await window.desktop.advanced.call('estado',[])).navegadores.some(profile=>profile.perfilId===id&&profile.status==='ok'),advancedId);
  let firstScriptTimeout;
  try{await Promise.race([firstScript,new Promise((_,reject)=>{firstScriptTimeout=setTimeout(()=>reject(Error('A página local não confirmou a execução do primeiro script.')),15000);})]);}
  finally{clearTimeout(firstScriptTimeout);}
  assert.ok(localRequests.includes('/executado'),'A página local não confirmou a execução do primeiro script.');
  const editedRow=page.getByRole('row',{name:'Perfil sintético editado',exact:true});
  await editedRow.getByRole('button',{name:'Abrir',exact:true}).click();
  await waitForObservation(page,async()=>(await window.desktop.workspace.running()).normal===1);
  assert.deepEqual(await page.evaluate(()=>window.desktop.workspace.running()),{normal:1,advanced:1});
  await page.getByRole('group',{name:'Modo de trabalho'}).getByRole('button',{name:'Avançado',exact:true}).click();
  await page.getByRole('heading',{name:'Perfis',exact:true,level:1}).waitFor();
  await page.getByRole('group',{name:'Modo de trabalho'}).getByRole('button',{name:'Normal',exact:true}).click();
  await editedRow.getByRole('button',{name:'Fechar',exact:true}).click();
  await waitForObservation(page,async()=>(await window.desktop.workspace.running()).normal===0);
  assert.deepEqual(await page.evaluate(()=>window.desktop.workspace.running()),{normal:0,advanced:1});
  await page.getByRole('button',{name:'Novo perfil',exact:true}).click();
  await editor.getByLabel('Nome do perfil').fill('Novo enquanto Avançado executa');
  await editor.getByRole('button',{name:'Criar',exact:true}).click();
  const newRow=page.getByRole('row',{name:'Novo enquanto Avançado executa',exact:true});
  await newRow.getByRole('button',{name:'Editar',exact:true}).click();
  await editor.getByLabel('Nome do perfil').fill('Editado enquanto Avançado executa');
  await editor.getByRole('button',{name:'Salvar perfil',exact:true}).click();
  await page.getByRole('row',{name:'Editado enquanto Avançado executa',exact:true}).waitFor();
  assert.ok((await page.evaluate(()=>window.desktop.advancedProfiles.list())).some(profile=>profile.id===advancedId&&profile.open));
  await page.evaluate(()=>window.desktop.advanced.call('salvarConfig',[{fecharTodosAoSair:false}]));
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(window=>window.webContents.getURL().startsWith('app://'))?.close());
  assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(window=>window.webContents.getURL().startsWith('app://'))?.isVisible()),false);
  assert.equal((await page.evaluate(()=>window.desktop.workspace.running())).advanced,1,'Recolher para a bandeja interrompeu a rotina');
  await app.evaluate(({app})=>app.emit('second-instance',{},[],''));
  assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(window=>window.webContents.getURL().startsWith('app://'))?.isVisible()),true);
  await page.evaluate(()=>window.desktop.advanced.call('salvarConfig',[{fecharTodosAoSair:true}]));
  await page.evaluate(()=>window.desktop.advanced.call('encerrarTodos',[]));
  await waitForObservation(page,async()=>!(await window.desktop.advancedProfiles.list()).some(profile=>profile.open));
  await close();
  ({page,application:app,catalog}=await open());
  assert.ok((await page.evaluate(()=>window.desktop.profiles.list())).some(profile=>profile.id===normalId));
  assert.ok((await page.evaluate(()=>window.desktop.advancedProfiles.list())).some(profile=>profile.id===advancedId));
  assert.ok(!(await page.evaluate(()=>window.desktop.profiles.list())).some(profile=>profile.id===advancedId));
  assert.ok(!(await page.evaluate(()=>window.desktop.advancedProfiles.list())).some(profile=>profile.id===normalId));
  console.log('Catálogos persistentes separados; rotina Avançada preservada durante criação, abertura e fechamento no Normal.');
});}finally{await new Promise(resolve=>local.close(resolve));}
