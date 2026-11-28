import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {installConvertedCatalog} from '../scripts/importar-catalogo-dolphin.mjs';
import {build} from 'esbuild';
import {createRequire} from 'node:module';

const mod={exports:{}};
const output=await build({entryPoints:['src/shared/fingerprint-pool.ts'],bundle:true,platform:'node',format:'cjs',write:false});
new Function('module','exports','require',output.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url));

test('catálogo ampliado mantém ordem, SHA e permite apenas seleção manual de um registro',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'studio-catalog-v2-'));
 try{
  const catalog=join(dir,'catalog.json'),manifest=join(dir,'manifest.json');
  const data=Buffer.from(JSON.stringify({fingerprints:[{studioId:'dolphin-0001'}, {studioId:'dolphin-0002'}]}));
  const sha=createHash('sha256').update(data).digest('hex');
  await writeFile(catalog,data);
  await writeFile(manifest,JSON.stringify({outputs:{'catalogo-studio.json':{sha256:sha,bytes:data.length}},inputs:[{records:2}]}));
  const installed=await installConvertedCatalog(catalog,manifest,dir);
  assert.equal(installed.sha256,sha);
  assert.deepEqual(JSON.parse(await readFile(installed.manifest,'utf8')),{schema:1,sha256:sha,count:2,source:'Claude export'});
  assert.equal(createHash('sha256').update(await readFile(installed.path)).digest('hex'),sha);
  assert.throws(()=>mod.exports.selectEntries({manualOnly:true,eligible:[{id:'dolphin-0001'}]},{mode:'auto'},1),/desativada/);
  assert.throws(()=>mod.exports.selectEntries({manualOnly:true,eligible:[{id:'dolphin-0001'}]},{mode:'manual',id:'dolphin-0001'},1),/não selecionado/);
  assert.deepEqual(mod.exports.selectEntries({manualOnly:true,eligible:[{id:'dolphin-0001'}]},{mode:'manual',id:'dolphin-0001',source:'expanded'},1),['dolphin-0001']);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('importador rejeita divergência de hash',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'studio-catalog-bad-'));
 try{
  const file=join(dir,'catalog.json'),manifest=join(dir,'manifest.json');
  await writeFile(file,JSON.stringify({fingerprints:[]}));
  await writeFile(manifest,JSON.stringify({outputs:{'catalogo-studio.json':{sha256:'0'.repeat(64),bytes:1}},inputs:[{records:2}]}));
  await assert.rejects(installConvertedCatalog(file,manifest,dir),/SHA-256/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
