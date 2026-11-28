import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdtemp,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';

test('o pacote regional mantém cada UUID de compatibilidade no catálogo dos seus dados atuais',async()=>{
  const {outputFiles}=await build({entryPoints:['src/main/compatibility-engine.ts'],bundle:true,write:false,platform:'node',format:'cjs',packages:'external'});
  const mod={exports:{}};
  new Function('module','exports','require','__dirname',outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url),resolve('dist'));
  const {CompatibilityEngine,compatibilityCatalog:[current,prior]}=mod.exports;
  const fresh=randomUUID(),migrated=randomUUID(),personal=randomUUID();
  const store={compatibilityRoutes:()=>[],compatibilityProfiles:key=>{
    if(key===prior.id)return [{id:personal}];
    if(key==='chrome-testing-159.0.8154.33-private')return [{id:migrated},{id:fresh}];
    return [];
  }};
  const root=await mkdtemp(join(tmpdir(),'studio-package-'));
  try{
    await mkdir(join(root,'compatibility-profiles',prior.id+'-private',migrated),{recursive:true});
    for(const [release,ids] of [[current,[fresh]],[prior,[personal,migrated]]]){
      const engine=new CompatibilityEngine(root,store,release);
      const state=await engine.status();
      assert.deepEqual(state.profiles.map(p=>p.id).sort(),ids.sort());
    }
  }finally{await rm(root,{recursive:true,force:true});}
});
