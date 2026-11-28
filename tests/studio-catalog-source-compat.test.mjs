import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import {createRequire} from 'node:module';

const {outputFiles}=await build({entryPoints:['src/shared/fingerprint-pool.ts'],
  bundle:true,write:false,platform:'node',format:'cjs',packages:'external'});
const module={exports:{}};
new Function('module','exports','require',outputFiles[0].text)
  (module,module.exports,createRequire(import.meta.url));
const {selectEntries}=module.exports;
const pool={manualOnly:true,supportsIndividualHardware:false,
 eligible:[
   {id:'dolphin-0001',configuration:'one'},
   {id:'dolphin-0002',configuration:'two'}
 ]};
test('catálogo instalado aceita seleção manual sem source expanded',()=>{
 assert.deepEqual(selectEntries(pool,{mode:'manual',id:'dolphin-0002'},1),['dolphin-0002']);
});
test('catálogo instalado aceita seleção automática sem source expanded',()=>{
 assert.equal(selectEntries(pool,{mode:'auto'},2).length,2);
});
test('referências inexistentes continuam bloqueadas',()=>{
 assert.throws(()=>selectEntries(pool,{mode:'manual',id:'desconhecido'},1),/compatível/);
});

test('lote de 20 referências distintas do catálogo verificado respeita limite geral de 100',()=>{
 const many={manualOnly:true,supportsIndividualHardware:false,eligible:Array.from({length:30},(_,i)=>({
  id:'dolphin-'+String(i+1).padStart(4,'0'),
  configuration:'configuration-'+i
 }))};
 const ids=selectEntries(many,{mode:'auto'},20);
 assert.equal(ids.length,20);
 assert.equal(new Set(ids).size,20);
 assert.throws(()=>selectEntries(many,{mode:'auto'},101),/Quantidade/);
});
test('não bloqueia lote quando CPU/RAM se repetem; IDs únicos permanecem disponíveis',()=>{
 const duplicates={manualOnly:true,supportsIndividualHardware:false,eligible:[
  {id:'dolphin-0001',configuration:'same'},
  {id:'dolphin-0002',configuration:'same'}
 ]};
 const ids=selectEntries(duplicates,{mode:'auto'},2);
 assert.equal(ids.length,2);
 assert.equal(new Set(ids).size,2);
});
