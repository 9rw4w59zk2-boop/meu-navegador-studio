import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {build} from 'esbuild';

const require=createRequire(import.meta.url);
const {verifyCatalogue}=require('../scripts/verificar-catalogo.cjs');
const compiled=await build({entryPoints:['src/main/profile-store.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {ProfileStore}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const digest=async file=>createHash('sha256').update(await readFile(file)).digest('hex');

async function catalogues(t){
  const root=await mkdtemp(join(tmpdir(),'studio-checker-test-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const normal=join(root,'perfis.sqlite'),advanced=join(root,'workspaces','advanced','perfis.sqlite');
  await mkdir(join(root,'workspaces','advanced'),{recursive:true});
  for(const [scope,file] of [['normal',normal],['advanced',advanced]]){
    const store=new ProfileStore(file,scope);
    try{store.create({name:'Sintético '+scope,group:'Teste',home:'',engine:'privacy160'});}
    finally{store.close();}
  }
  return {root,normal,advanced};
}

test('restore checker accepts both real SQLite catalogues without changing their bytes',async t=>{
  const {root,normal,advanced}=await catalogues(t);
  const before=await Promise.all([digest(normal),digest(advanced)]);
  assert.deepEqual(verifyCatalogue(root),{
    normal:{version:5,profiles:1,compatibility:0},advanced:{version:5,profiles:1,compatibility:0}
  });
  assert.deepEqual(await Promise.all([digest(normal),digest(advanced)]),before);
});

test('corrupt Advanced SQLite rejects the whole prepared restore and preserves Normal',async t=>{
  const {root,normal,advanced}=await catalogues(t),before=await digest(normal);
  await writeFile(advanced,Buffer.from('corrupted synthetic sqlite'));
  assert.throws(()=>verifyCatalogue(root),/database|SQLite|file/i);
  assert.equal(await digest(normal),before);
});

test('read-only restore checker rejects a syntactically valid database with invalid profile UUID',async t=>{
  const {root,advanced}=await catalogues(t);
  const db=new DatabaseSync(advanced);
  try{db.prepare('UPDATE profiles SET id=?').run('../not-a-profile');}finally{db.close();}
  assert.throws(()=>verifyCatalogue(root),/Identificador/);
});
