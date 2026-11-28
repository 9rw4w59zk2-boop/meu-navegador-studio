import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

async function load(entry){
  const result=await build({entryPoints:[entry],bundle:true,platform:'node',format:'cjs',packages:'external',write:false});
  const m={exports:{}};
  new Function('module','exports','require',result.outputFiles[0].text)(m,m.exports,createRequire(import.meta.url));
  return m.exports;
}
const pool=await load('src/shared/fingerprint-pool.ts');
const {ProfileStore}=await load('src/main/profile-store.ts');
const rows=Array.from({length:11},(_,i)=>({
  id:'dolphin-'+String(i+1).padStart(4,'0'),
  configuration:JSON.stringify(['cpu-ram',i+1,8]),hardware:{cpu:i+1,ram:8},
  manual:{limits:{cpu:i+1,memory:8}}}));
test('auto Advanced selects ten distinct IDs without repeating hardware keys',()=>{
 const ids=pool.selectEntries({manualOnly:true,supportsIndividualHardware:true,eligible:rows},
   {mode:'auto',source:'expanded'},10);
 assert.equal(ids.length,10);assert.equal(new Set(ids).size,10);
 assert.throws(()=>pool.selectEntries({manualOnly:true,supportsIndividualHardware:true,eligible:rows},
   {mode:'auto',source:'expanded'},11),/máximo 10/);
});
test('SQLite limits Normal to one and Advanced to ten, independently, persisting after reopen',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'studio-5666-10-'));
 const make=(i)=>({id:'dolphin-'+String(i).padStart(4,'0'),sha256:'a'.repeat(64),
   version:'160.0.8176.0',windowSize:'1200x800',trial:true});
 const profile=n=>({name:n,group:'QA',home:'',engine:'privacy160'});
 let n,a;
 try{
  n=new ProfileStore(join(dir,'normal.sqlite'),'normal');
  a=new ProfileStore(join(dir,'advanced.sqlite'),'advanced');
  n.create(profile('normal1'),id=>n.recordCatalog(id,make(1)));
  assert.throws(()=>n.create(profile('normal2'),id=>n.recordCatalog(id,make(2))),/um perfil experimental/);
  const ids=Array.from({length:10},(_,i)=>a.create(profile('advanced'+i),id=>a.recordCatalog(id,make(i+1))));
  assert.equal(new Set(ids).size,10);assert.equal(a.list().length,10);
  assert.throws(()=>a.create(profile('advanced11'),id=>a.recordCatalog(id,make(11))),/dez perfis experimentais/);
  a.close();a=new ProfileStore(join(dir,'advanced.sqlite'),'advanced');
  assert.equal(a.list().length,10);
  assert.throws(()=>a.duplicate(ids[0]),/duplicar/);
  a.markDeleting(ids[0]);a.finishDeletion(ids[0]);
  a.create(profile('new10'),id=>a.recordCatalog(id,make(11)));
  assert.equal(a.list().length,10);
 }finally{n?.close();a?.close();await rm(dir,{recursive:true,force:true});}
});
