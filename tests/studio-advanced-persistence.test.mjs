import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {createRequire} from 'node:module';
import {build} from 'esbuild';

const root=process.cwd(),require=createRequire(import.meta.url);
await fs.mkdir(path.join(root,'test-results'),{recursive:true});
const temp=await fs.mkdtemp(path.join(root,'test-results/advanced-persist-'));
const handlers=new Map(),media=new Map(),events=[],key=randomBytes(32);let secureAvailable=true;
const display={id:1,bounds:{x:0,y:0,width:1920,height:1080},workArea:{x:0,y:0,width:1920,height:1040}};
const fixture={
 app:{getVersion:()=> '0.4.0-test',setLoginItemSettings:()=>{},getPath:()=>temp,on:()=>{}},
 ipcMain:{handle:(name,fn)=>{if(handlers.has(name))throw Error('duplicate handler');handlers.set(name,fn);},removeHandler:name=>handlers.delete(name)},
 screen:{getPrimaryDisplay:()=>display,getAllDisplays:()=>[display]},
 protocol:{registerSchemesAsPrivileged:()=>{},handle:(name,fn)=>media.set(name,fn)},
 shell:{openPath:async()=>'',showItemInFolder:()=>{}},dialog:{showSaveDialog:async()=>({canceled:true})},
 net:{fetch:()=>{throw Error('file fetch not used in this test');}},BrowserWindow:class {},
 safeStorage:{isEncryptionAvailable:()=>secureAvailable}
};
fixture.safeStorage.encryptString=text=>{if(!secureAvailable)throw Error('safeStorage unavailable');const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv),body=Buffer.concat([cipher.update(text,'utf8'),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),body]);};
fixture.safeStorage.decryptString=data=>{const dec=createDecipheriv('aes-256-gcm',key,data.subarray(0,12));dec.setAuthTag(data.subarray(12,28));return Buffer.concat([dec.update(data.subarray(28)),dec.final()]).toString('utf8');};
globalThis.__advancedFixture=fixture;
const plugin={name:'synthetic-platform',setup(b){
 b.onResolve({filter:/^electron$/},()=>({path:'electron',namespace:'synthetic'}));
 b.onLoad({filter:/.*/,namespace:'synthetic'},()=>({contents:'const e=globalThis.__advancedFixture; export const app=e.app,ipcMain=e.ipcMain,screen=e.screen,protocol=e.protocol,shell=e.shell,dialog=e.dialog,net=e.net,BrowserWindow=e.BrowserWindow,safeStorage=e.safeStorage;',loader:'js'}));
 b.onResolve({filter:/^\.\.\/external-engine$/},args=>args.importer.endsWith('native-profiles.ts')?{path:'external-engine',namespace:'stub-engine'}:undefined);
 b.onLoad({filter:/.*/,namespace:'stub-engine'},()=>({contents:'export async function installedPrivacyVersion(){return "160.0.8176.0"}',loader:'js'}));
 b.onResolve({filter:/^\.\.\/profile-store$/},args=>args.importer.endsWith('native-profiles.ts')?{path:'profile-store',namespace:'stub-store'}:undefined);
 b.onLoad({filter:/.*/,namespace:'stub-store'},()=>({contents:'export function profileId(id){if(typeof id!=="string"||!/[a-f0-9-]{36}/i.test(id))throw Error("ID inválido");return id}',loader:'js'}));
}};
async function bundle(source,name){const out=path.join(temp,name+'.cjs');await build({entryPoints:[path.join(root,source)],outfile:out,platform:'node',format:'cjs',bundle:true,packages:'external',plugins:[plugin],logLevel:'silent'});return require(out);}
const privateStore=await bundle('src/main/advanced/private-json.ts','private');
const serviceModule=await bundle('src/main/advanced/index.ts','service');
const originalFetch=globalThis.fetch;
globalThis.fetch=async(url)=>{assert.ok(String(url).startsWith('http://127.0.0.1:'),'no external calls in the test');return new Response('{}',{status:503});};
after(async()=>{globalThis.fetch=originalFetch;delete globalThis.__advancedFixture;await fs.rm(temp,{recursive:true,force:true});});

test('private settings are encrypted and valid recovery copies survive a corrupt primary write',async()=>{
 const file=path.join(temp,'private','state.private'),secret='synthetic-private-secret';
 privateStore.writePrivateJson(file,{secret,value:1});assert.equal((await fs.readFile(file)).includes(secret),false);
 privateStore.writePrivateJson(file,{secret,value:2});await fs.writeFile(file,'corrupt');
 assert.equal(privateStore.readPrivateJson(file,{}).value,1);
 privateStore.writePrivateJson(file,{secret,value:3});assert.equal(privateStore.readPrivateJson(file,{}).value,3);
 assert.equal(privateStore.readPrivateJson(file+'.bak',{}).value,1,'valid backup was not replaced by corrupt bytes');
 await fs.writeFile(file,'corrupt-again');await fs.writeFile(file+'.bak','corrupt-too');await assert.rejects(async()=>privateStore.readPrivateJson(file,{}));
});

test('complete Advanced dispatcher commits settings before success, rejects failed encryption, scopes cleanup and restores prior pause on cancelled quit',async()=>{
 const dir=path.join(temp,'advanced'),legacy=path.join(temp,'studio-gallery');await fs.mkdir(legacy,{recursive:true});const legacyName='studio-'+randomUUID()+'.png';await fs.writeFile(path.join(legacy,legacyName),Buffer.from([137,80,78,71]));
 const normalId=randomUUID(),normal=new Map([[normalId,{name:'personal-preserved',cookie:'private-normal'}]]),advanced=new Map(),deleted=[];
 const central={isDestroyed:()=>false,webContents:{isDestroyed:()=>false,send:(channel,data)=>events.push([channel,data])}};
 const manager={list:()=>[...advanced.values()],paste:{stage:()=>[{ticket:'synthetic-ticket'}],discard:()=>{}},async createConfigured(settings,options){const id=randomUUID();advanced.set(id,{id,...settings,proxy:options.proxy.endpoint});return id;},async close(){},async removeAutomationProfile(id){if(!advanced.has(id))throw Error('Não é perfil Avançado');deleted.push(id);advanced.delete(id);},setIdentity(){},async setProxy(){}};
 const catalogue={workspace:'advanced',get:id=>{const p=advanced.get(id);if(!p)throw Error('Perfil inexistente no Avançado');return p;},list:()=>[...advanced.values()]};
 const service=serviceModule.registerAdvanced(event=>{if(event?.sender!=='central')throw Error('Origem não autorizada');return central;},{dataDir:dir,legacyGalleryDir:legacy,profiles:manager,store:catalogue,getWindow:()=>central});
 try{
  assert.ok(service.actions.length>100);assert.equal(service.keepRunningWhenHidden,false);
  const ipc=handlers.get('advanced:call');await assert.rejects(ipc({sender:'site'},'obterConfig',[]),/autorizada/);
  await service.execute('salvarConfig',[{fecharTodosAoSair:false,tentativasReabrir:20}]);assert.equal(service.keepRunningWhenHidden,true);
  const disk=privateStore.readPrivateJson(path.join(dir,'advanced-config.private'),{});assert.equal(disk.config.tentativasReabrir,20);
  if(process.platform==='win32'){
    secureAvailable=false;await assert.rejects(service.execute('salvarConfig',[{tentativasReabrir:2}]),/proteção/);secureAvailable=true;
    assert.equal((await service.execute('obterConfig',[])).tentativasReabrir,20,'failed write must restore memory');
  }else{
    secureAvailable=false;
    await service.execute('salvarConfig',[{tentativasReabrir:2}]);
    assert.equal((await service.execute('obterConfig',[])).tentativasReabrir,2);
    secureAvailable=true;
    await service.execute('salvarConfig',[{tentativasReabrir:20}]);
  }
  const options={quantidade:2,nomeBase:'Synthetic',comecarDe:1,modoProxy:'nenhum',tipoProxy:'http',etiqueta:'QA',sistema:'windows',abrirAoCriar:false};
  const created=await service.execute('criarEmMassa',[options]);assert.equal(created.feitos,2);assert.deepEqual(created.erros,[]);assert.equal(advanced.size,2);assert.equal(normal.size,1);
  const urlOptions={...options,quantidade:10,nomeBase:'URL normalizada',etiqueta:'URLs',site:'www.google.com.br',site2:'http://127.0.0.1:8787/ready'};
  const ten=await service.execute('criarEmMassa',[urlOptions]);assert.equal(ten.feitos,10);assert.equal(ten.criados,10);assert.equal(ten.estado,'concluido');assert.deepEqual(ten.erros,[]);
  const urlProfiles=(await service.execute('listarPerfis',[])).filter(p=>p.nome.startsWith('URL normalizada'));
  assert.equal(urlProfiles.length,10);assert.ok(urlProfiles.every(p=>p.site==='https://www.google.com.br/'&&p.site2===urlOptions.site2));
  const repeated=await service.execute('criarEmMassa',[urlOptions]);assert.equal(repeated.feitos,10);assert.equal(repeated.criados,0);assert.equal(repeated.pulados,10);assert.equal(advanced.size,12,'retry must reuse confirmed existing names');
  const creationEvents=()=>events.filter(([channel,payload])=>channel==='advanced:event'&&payload.canal==='progresso-criacao');
  const eventCount=creationEvents().length;assert.ok(eventCount>0,'the event assertion must observe real dispatcher progress');
  await assert.rejects(service.execute('criarEmMassa',[{...urlOptions,site2:'javascript:alert(1)'}]));
  assert.equal(advanced.size,12,'invalid secondary URL must be rejected before creating any profile');
  assert.equal(creationEvents().length,eventCount,'invalid batch must not report profile failures');
  await assert.rejects(service.execute('criarEmMassa',[{...urlOptions,modoProxy:'mesmo',proxyUnico:''}]),/proxy válido/);
  assert.equal(advanced.size,12);assert.equal(creationEvents().length,eventCount,'a missing prerequisite must not create a fictitious failed-profile event');
  const originalList=manager.list;manager.list=()=>{throw Error('Catálogo sintético indisponível');};
  try{await assert.rejects(service.execute('criarEmMassa',[urlOptions]),/Catálogo sintético indisponível/);}finally{manager.list=originalList;}
  assert.equal(advanced.size,12);assert.equal(creationEvents().length,eventCount,'an unconfirmed catalogue must not start a retry');
  await service.execute('salvarConfig',[{siteInicial:'www.google.com.br'}]);assert.equal((await service.execute('obterConfig',[])).siteInicial,'https://www.google.com.br/');
  await service.execute('definirSite',[urlProfiles[0].id,'example.org/path']);
  assert.equal((await service.execute('listarPerfis',[])).find(p=>p.id===urlProfiles[0].id).site,'https://example.org/path');
  await service.execute('alterarSitesEmMassa',[[urlProfiles[0].id],'http://localhost:8787/ready']);
  assert.equal((await service.execute('listarPerfis',[])).find(p=>p.id===urlProfiles[0].id).site,'http://localhost:8787/ready');
  const favorites=await service.execute('salvarFavoritoPerfil',['Local','www.google.com.br',{...options,site2:'example.org'}]);
  assert.equal(favorites[0].site,'https://www.google.com.br/');assert.equal(favorites[0].configuracao.site2,'https://example.org/');
  const old=(await service.execute('galeria',[])).find(x=>x.arquivo==='legado-'+legacyName);assert.equal(old.somenteLeitura,true);await assert.rejects(service.execute('apagarDaGaleria',[old.arquivo]),/preservado/);assert.deepEqual(await fs.readFile(path.join(legacy,legacyName)),Buffer.from([137,80,78,71]));
  await service.execute('pausar',[]);await service.prepareShutdown();await assert.rejects(service.execute('adicionar',[1]),/encerrando/);service.resumeAfterCancelledQuit();assert.equal((await service.execute('estado',[])).pausado,true,'existing pause must not be resumed');
  await service.execute('salvarConfig',[{apagarAoSair:true,etiquetaApagarAoSair:'QA'}]);await service.prepareShutdown();await service.finalizeShutdown();assert.equal(deleted.length,2);assert.equal(normal.get(normalId).name,'personal-preserved');
 }finally{secureAvailable=true;await service.dispose();}
 assert.equal(handlers.has('advanced:call'),false);assert.equal(normal.size,1);
});
