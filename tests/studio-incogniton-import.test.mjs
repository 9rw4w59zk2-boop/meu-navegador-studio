import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

async function load(path){
 const bundle=await build({entryPoints:[path],bundle:true,platform:'node',
   format:'cjs',packages:'external',write:false});
 const module={exports:{}};
 new Function('module','exports','require',bundle.outputFiles[0].text)(module,module.exports,createRequire(import.meta.url));
 return module.exports;
}
const {parseIncognitonCsv,csvReferencePrivacy}=await load('src/shared/incogniton-import.ts');
const {ProfileStore}=await load('src/main/profile-store.ts');

test('importa CSV Incogniton com campos oficiais, UTF-8 e WebRTC',()=>{
 const csv='\uFEFFprofile_name,Timezone_timezone_name,WebRTC_behavior,simulated_operating_system,Proxy_proxy_url\n'+
 'Minha conta,America/Sao_Paulo,altered,Windows,proxy.exemplo:1234\n'+
 'Outra,Europe/Paris,disabled,Windows,\n';
 const data=parseIncognitonCsv(csv);
 assert.equal(data.rows.length,2);
 assert.equal(data.rows[0].identity.referenceTimeZone,'America/Sao_Paulo');
 assert.equal(data.rows[0].identity.webRTC,'altered');
 assert.equal(data.rows[1].identity.webRTC,'blocked');
 assert.equal(data.rows[0].proxyUrl,'proxy.exemplo:1234');
 assert.ok(!data.ignoredColumns.includes('proxy_proxy_url'));
 assert.equal(data.rows[0].home,'');
});
test('importação opcional copia as seis escolhas manuais sem perder o fuso',()=>{
 const from=parseIncognitonCsv('profile_name,Timezone_timezone_name\\nConta,America/Sao_Paulo\\n'.replaceAll('\\n','\n')).rows[0].identity;
 const identity=csvReferencePrivacy(from);
 assert.equal(identity.mode,'manual');
 assert.equal(identity.webRTC,'altered');
 assert.equal(identity.referenceTimeZone,'America/Sao_Paulo');
 assert.deepEqual(identity.noise,['canvas','audio']);
 assert.deepEqual(identity.individualNoise,['canvas','audio']);
 assert.equal(identity.nativeWebglInfo,true);
 assert.equal(identity.maskWebgl,undefined);
 assert.equal(identity.webglLabels,undefined);
 assert.equal(identity.graphics,undefined);
 assert.equal(identity.restrictions?.includes('webgpu')??false,false);
});
test('identidade automática do CSV pode receber política manual por opção',()=>{
 const identity=csvReferencePrivacy({version:1,mode:'automatic'});
 assert.equal(identity.mode,'manual');
 assert.equal(identity.webRTC,'altered');
 assert.deepEqual(identity.noise,['canvas','audio']);
});

test('CSV aceita proxy por linha e fingerprint individual, com IDs estáveis',()=>{
 const csv=[
 'profile_name,Proxy_proxy_url,Proxy_proxy_username,Proxy_proxy_password,studio_fingerprint_id',
 'Conta A,socks5://proxy.exemplo:1080,alice,secret,dolphin-0123',
 'Conta B,http://proxy2.exemplo:8000,,,auto'
 ].join('\n');
 const result=parseIncognitonCsv(csv);
 assert.equal(result.rows[0].proxyUrl,'socks5://proxy.exemplo:1080');
 assert.equal(result.rows[0].proxyUsername,'alice');
 assert.equal(result.rows[0].proxyPassword,'secret');
 assert.equal(result.rows[0].fingerprintId,'dolphin-0123');
 assert.equal(result.rows[1].fingerprintId,'auto');
 assert.ok(!result.ignoredColumns.includes('studio_fingerprint_id'));
});
test('CSV rejeita credenciais incompletas ou fingerprint ID inválido',()=>{
 assert.throws(()=>parseIncognitonCsv('profile_name,Proxy_proxy_url,Proxy_proxy_username\nA,proxy:8080,alice'),/usuário e senha/);
 assert.throws(()=>parseIncognitonCsv('profile_name,studio_fingerprint_id\nA,arbitrario'),/studio_fingerprint_id/);
});

test('separador ponto e vírgula aceita vírgulas nas notas e aspas',()=>{
 const csv='profile_name;profile_notes;WebRTC_behavior\n'+
 '"Empresa, B";"nota; com ""texto""";real\n';
 const data=parseIncognitonCsv(csv);
 assert.equal(data.rows[0].name,'Empresa, B');
 assert.equal(data.rows[0].identity.mode,'automatic');
});
test('CSV sem ajustes ou com WebRTC real gera identidade nativa automática',()=>{
 const csv=['profile_name,WebRTC_behavior','Sem ajustes,','Nativo,real',''].join('\n');
 const data=parseIncognitonCsv(csv);
 assert.equal(data.rows.length,2);
 assert.ok(data.rows.every(row=>row.identity.mode==='automatic'));
});

test('rejeita CSV malformado, versões sem suporte e dados inválidos',()=>{
 assert.throws(()=>parseIncognitonCsv('foo,bar\na,b\n'),/profile_name/);
 assert.throws(()=>parseIncognitonCsv('profile_name;simulated_operating_system\nX;macOS\n'),/Windows/);
 assert.throws(()=>parseIncognitonCsv('profile_name;Timezone_timezone_name\nX;Foo\\/Bar\n'),/Fuso/);
 assert.throws(()=>parseIncognitonCsv('profile_name,profile_name\nX,Y\n'),/repetidos/);
 assert.throws(()=>parseIncognitonCsv('profile_name\n"sem fim\n'),/aspas/);
});
test('salva em SQLite somente metadados e ignora nomes já existentes',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'studio-incogniton-import-'));
 let store;
 try{
   store=new ProfileStore(join(dir,'normal.sqlite'),'normal');
   store.create({name:'Já existe',group:'Pessoal',home:''});
   const rows=parseIncognitonCsv('profile_name,WebRTC_behavior,Timezone_timezone_name\n'+
     'Já existe,real,\nNova,altered,America/Sao_Paulo\nNova,altered,America/Sao_Paulo\n').rows;
   const imported=store.importIncogniton(rows);
   assert.equal(imported.created,1);
   assert.equal(imported.skipped,2);
   const list=store.list();
   assert.equal(list.length,2);
   const item=list.find(x=>x.name==='Nova');
   assert.equal(item.engine,'privacy160');
   assert.equal(store.identity(item.id).requested.webRTC,'altered');
   assert.equal(store.identity(item.id).requested.referenceTimeZone,'America/Sao_Paulo');
   store.close();store=new ProfileStore(join(dir,'normal.sqlite'),'normal');
   assert.equal(store.list().length,2);
 }finally{store?.close();await rm(dir,{recursive:true,force:true});}
});
test('nenhum perfil criado quando CSV tem linha inválida',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'studio-incogniton-invalid-'));
 let store;
 try{
   store=new ProfileStore(join(dir,'normal.sqlite'),'normal');
   assert.throws(()=>parseIncognitonCsv('profile_name,WebRTC_behavior\nOK,real\nFalha,desconhecido\n'),/WebRTC_behavior/);
   assert.equal(store.list().length,0);
 }finally{store?.close();await rm(dir,{recursive:true,force:true});}
});
