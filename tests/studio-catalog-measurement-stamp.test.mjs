import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,mkdir,writeFile,utimes,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {build} from 'esbuild';

const compiled=await build({entryPoints:['src/main/catalog-measurement-stamp.ts'],
  bundle:true,platform:'node',format:'cjs',packages:'external',write:false});
const m={exports:{}};
new Function('module','exports','require',compiled.outputFiles[0].text)(m,m.exports,createRequire(import.meta.url));
const {catalogMeasurementStamp}=m.exports;

test('cache de fingerprints muda quando v8.dll, content.dll ou JSON mudam',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'studio-catalog-stamp-'));
 try{
  const bin=join(dir,'chrome.exe'),v8=join(dir,'v8.dll'),content=join(dir,'content.dll'),json=join(dir,'catalog.json');
  await Promise.all([writeFile(bin,'binario160'),writeFile(v8,'v8 antigo'),writeFile(content,'content antiga'),writeFile(json,'{}')]);
  const first=await catalogMeasurementStamp(bin,json,'manifest-v1');
  await writeFile(v8,'v8 novo e maior');
  const changedV8=await catalogMeasurementStamp(bin,json,'manifest-v1');
  assert.notEqual(changedV8,first,'recompilar V8 invalida a medicao');
  await writeFile(content,'content nova e maior');
  const changedContent=await catalogMeasurementStamp(bin,json,'manifest-v1');
  assert.notEqual(changedContent,changedV8,'recompilar content.dll invalida a medicao');
  await writeFile(json,'{"fingerprints":[]}');
  const changedCatalog=await catalogMeasurementStamp(bin,json,'manifest-v1');
  assert.notEqual(changedCatalog,changedContent,'trocar catalogo invalida a medicao');
  assert.notEqual(await catalogMeasurementStamp(bin,json,'manifest-v2'),changedCatalog);
  assert.equal(await catalogMeasurementStamp(bin,json,'manifest-v1'),changedCatalog);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('falha explicitamente se o chrome.exe ou o JSON desapareceu',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'studio-catalog-invalid-'));
 try{
  const bin=join(dir,'chrome.exe'),json=join(dir,'catalog.json');
  await writeFile(bin,'chromium');
  await assert.rejects(catalogMeasurementStamp(bin,json,'manifest'));
  await writeFile(json,'{}');
  await rm(bin);
  await assert.rejects(catalogMeasurementStamp(bin,json,'manifest'));
 }finally{await rm(dir,{recursive:true,force:true});}
});
