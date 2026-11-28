import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {build} from 'esbuild';

const {outputFiles}=await build({entryPoints:['src/shared/fingerprint-pool.ts'],
  bundle:true,write:false,platform:'node',format:'cjs',packages:'external'});
const m={exports:{}};
new Function('module','exports','require',outputFiles[0].text)(m,m.exports,createRequire(import.meta.url));
const {assessPool,decodeEntry,selectEntries}=m.exports;
const doc=JSON.parse(await readFile('resources/fingerprints/dolphin-fingerprints-pool.json','utf8'));
const base=doc.fingerprints[0],a=decodeEntry(base,'dolphin-0001');
const ua=a.ua.replace(/Chrome\/\d+/,'Chrome/160');
const version='160.0.8176.0';
const reading={version,ua,httpUA:ua,platform:'Win32',chPlatform:'Windows',httpPlatform:'Windows',
  architecture:'x86',fullVersion:version,httpFullVersion:version,
  gl1Vendor:a.vendor,gl1Renderer:a.renderer,glVendor:a.vendor,glRenderer:a.renderer,
  gl:a.gl,gpu:a.gpu,cpu:a.cpu,ram:a.ram,width:a.width,height:a.height,ratio:1,
  workWidth:1920,workHeight:1040};

test('catalogo podado conserva studioId original em vez de reenumerar',()=>{
  const rows=[
    {...base,studioId:'dolphin-0001'},
    {...base,studioId:'dolphin-0008'},
    {...base,studioId:'dolphin-5666'}
  ];
  const result=assessPool(rows,reading,true,true);
  assert.deepEqual(result.records.map(x=>x.id),['dolphin-0001','dolphin-0008','dolphin-5666']);
  assert.deepEqual(result.eligible.map(x=>x.id),['dolphin-0001','dolphin-0008','dolphin-5666']);
});

test('catalogo integrado sem studioId conserva numeracao antiga',()=>{
  const result=assessPool([base,base],reading,true,true);
  assert.deepEqual(result.records.map(x=>x.id),['dolphin-0001','dolphin-0002']);
});

test('IDs repetidos no CSV externo sao identificados como registros invalidos',()=>{
  const result=assessPool([{...base,studioId:'dolphin-0009'},
      {...base,studioId:'dolphin-0009'}],reading,true,true);
  assert.equal(result.counts['Registro inválido'],1);
  assert.equal(result.eligible.filter(x=>x.id==='dolphin-0009').length,1);
});

test('selecao do catalogo mantem os limites da semifinal',()=>{
  const result={manualOnly:true,supportsIndividualHardware:false,
    eligible:Array.from({length:20},(_,i)=>({id:'dolphin-'+String(i+1).padStart(4,'0'),
      configuration:'cfg-'+i}))};
  assert.equal(selectEntries(result,{mode:'auto',source:'expanded'},10).length,10);
  assert.throws(()=>selectEntries(result,{mode:'auto',source:'expanded'},11),/máximo 10/);
});
