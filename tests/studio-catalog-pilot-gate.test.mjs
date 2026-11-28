import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
import {build} from 'esbuild';

const {outputFiles}=await build({entryPoints:['src/main/profile-store.ts'],
  bundle:true,platform:'node',format:'cjs',packages:'external',write:false});
const module={exports:{}};
new Function('module','exports','require',outputFiles[0].text)(module,module.exports,createRequire(import.meta.url));
const {ProfileStore}=module.exports;
const receipt=(i)=>({id:'dolphin-'+String(i).padStart(4,'0'),
  sha256:'a'.repeat(64),version:'160.0.8176.0',windowSize:'1200x800',trial:true});
const settings=n=>({name:n,group:'QA',home:'',engine:'privacy160'});

test('um único perfil ampliado no Normal; duplicação proibida; excluir libera o slot',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'studio-normal-trial-'));
 let store;
 try{
  store=new ProfileStore(join(dir,'normal.sqlite'),'normal');
  const first=store.create(settings('Primeiro'),id=>store.recordCatalog(id,receipt(1)));
  assert.equal(store.list().length,1);
  assert.throws(()=>store.create(settings('Segundo'),id=>store.recordCatalog(id,receipt(2))),/apenas um perfil experimental/);
  assert.equal(store.list().length,1,'transação rejeitada não pode deixar perfil parcial');
  assert.throws(()=>store.duplicate(first),/duplicar/);
  store.close();store=undefined;
  store=new ProfileStore(join(dir,'normal.sqlite'),'normal');
  assert.throws(()=>store.create(settings('Terceiro'),id=>store.recordCatalog(id,receipt(3))),/apenas um perfil experimental/);
  store.markDeleting(first);store.finishDeletion(first);
  const next=store.create(settings('Novo teste'),id=>store.recordCatalog(id,receipt(4)));
  assert.equal(store.list()[0].id,next);
 }finally{store?.close();await rm(dir,{recursive:true,force:true});}
});

test('Avançado persiste a referência ampliada sem permitir duplicação',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'studio-advanced-trial-'));
 let store;
 try{
  store=new ProfileStore(join(dir,'advanced.sqlite'),'advanced');
  const id=store.create(settings('Experimental'),key=>store.recordCatalog(key,receipt(1)));
  store.close();store=new ProfileStore(join(dir,'advanced.sqlite'),'advanced');
  assert.equal(store.list()[0].catalogReference,receipt(1).id);
  assert.throws(()=>store.duplicate(id),/duplicar/);
 }finally{store?.close();await rm(dir,{recursive:true,force:true});}
});
