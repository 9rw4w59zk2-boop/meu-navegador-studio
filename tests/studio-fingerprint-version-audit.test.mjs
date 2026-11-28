import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {build} from 'esbuild';

const {outputFiles}=await build({entryPoints:['src/shared/fingerprint-pool.ts'],
 bundle:true,write:false,platform:'node',format:'cjs',packages:'external'});
const module={exports:{}};
new Function('module','exports','require',outputFiles[0].text)(module,module.exports,createRequire(import.meta.url));
const {assessPool,decodeEntry,selectEntries}=module.exports;

const json=JSON.parse(await readFile('resources/fingerprints/dolphin-fingerprints-pool.json','utf8'));
const entry=decodeEntry(json.fingerprints[0],'dolphin-0001');
const version='160.0.8176.0';
const ua=entry.ua.replace(/Chrome\/\d+/,'Chrome/160');
const reading={version,ua,httpUA:ua,platform:'Win32',chPlatform:'Windows',
 httpPlatform:'Windows',architecture:'x86',fullVersion:version,httpFullVersion:version,
 gl1Vendor:entry.vendor,gl1Renderer:entry.renderer,glVendor:entry.vendor,glRenderer:entry.renderer,
 gl:entry.gl,gpu:entry.gpu,cpu:entry.cpu,ram:entry.ram,width:entry.width,height:entry.height,
 ratio:1,workWidth:1920,workHeight:1040};

test('auditoria preserva versao historica real sem alterar o arquivo JSON',()=>{
 const rows=json.fingerprints.slice(0,3);
 const result=assessPool(rows,reading,true,true);
 assert.equal(Object.values(result.historicalMajorCounts).reduce((a,b)=>a+b,0),3);
 assert.equal(result.version,'160.0.8176.0');
 assert.ok(Object.keys(result.historicalMajorCounts).some(k=>k!=='160'));
 assert.equal(rows[0].useragent,entry.ua);
});

test('relatorio contabiliza registros invalidos sem atribuir versao inventada',()=>{
 const result=assessPool([json.fingerprints[0],{}],reading,true,true);
 assert.equal(result.total,2);
 assert.equal(Object.values(result.historicalMajorCounts).reduce((a,b)=>a+b,0),1);
 assert.equal(result.counts['Registro inválido'],1);
 assert.equal(result.records.length,2);
});

test('limite experimental da selecao automatica permanece inalterado',()=>{
 const result={manualOnly:true,eligible:Array.from({length:12},(_,i)=>({
   id:'finger-'+i,configuration:'unique-'+i
 }))};
 assert.throws(()=>selectEntries(result,{mode:'auto',source:'expanded'},11),/máximo 10/);
});
