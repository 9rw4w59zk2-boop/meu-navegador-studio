import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {createRequire} from 'node:module';

test('recordCatalog never enforces legacy trial slots (Normal and Advanced)',()=>{
 const source=readFileSync('src/main/profile-store.ts','utf8');
 const record=source.slice(source.indexOf('  recordCatalog('),source.indexOf('  /** Keep the legacy normal partition',source.indexOf('  recordCatalog(')));
 assert.ok(record.includes("INSERT INTO catalog_references"));
 assert.doesNotMatch(record,/INSERT INTO (?:experimental_catalog_slot|advanced_catalog_trials)/);
 assert.doesNotMatch(record,/dez perfis experimentais|apenas um perfil experimental/);
});

test('batch of 30 uses distinct fingerprint IDs even when CPU and RAM coincide',async()=>{
 const {outputFiles}=await build({entryPoints:['src/shared/fingerprint-pool.ts'],
   bundle:true,write:false,platform:'node',format:'cjs',packages:'external'});
 const module={exports:{}};
 new Function('module','exports','require',outputFiles[0].text)
   (module,module.exports,createRequire(import.meta.url));
 const records=Array.from({length:50},(_,i)=>({id:'catalog-'+i,configuration:'same'}));
 const result={eligible:records,supportsIndividualHardware:false};
 const selected=module.exports.selectEntries(result,{mode:'auto'},30);
 assert.equal(selected.length,30);
 assert.equal(new Set(selected).size,30);
});
