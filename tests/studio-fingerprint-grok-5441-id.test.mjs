import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {createRequire} from 'node:module';

const {outputFiles}=await build({entryPoints:['src/shared/fingerprint-pool.ts'],
  bundle:true,platform:'node',format:'cjs',packages:'external',write:false});
const m={exports:{}};
new Function('module','exports','require',outputFiles[0].text)(m,m.exports,createRequire(import.meta.url));
const {decodeEntry,assessPool}=m.exports;
const builtin=JSON.parse(await readFile('resources/fingerprints/dolphin-fingerprints-pool.json','utf8'));
const example=builtin.fingerprints[0];
const d=decodeEntry(example,'dolphin-0001');
const version='160.0.8176.0',ua=d.ua.replace(/Chrome\/\d+/,'Chrome/160');
const reading={version,ua,httpUA:ua,platform:d.platform,chPlatform:'Windows',httpPlatform:'Windows',
 architecture:d.arch,fullVersion:version,httpFullVersion:version,gl1Vendor:d.vendor,gl1Renderer:d.renderer,
 glVendor:d.vendor,glRenderer:d.renderer,gl:d.gl,gpu:d.gpu,cpu:d.cpu,ram:d.ram,
 width:d.width,height:d.height,ratio:1,workWidth:1920,workHeight:1040};

test('IDs externos do Claude sobrevivem à poda sem renumeração',()=>{
 const rows=[{...example,studioId:'dolphin-0001'},
             {...example,studioId:'dolphin-0246'},
             {...example,studioId:'dolphin-5666'}];
 const result=assessPool(rows,reading,true,true);
 assert.deepEqual(result.records.map(r=>r.id),
   ['dolphin-0001','dolphin-0246','dolphin-5666']);
});
test('catálogo interno Grok de 2000 mantém IDs originais',()=>{
 const result=assessPool([example,example],reading,true,true);
 assert.deepEqual(result.records.map(r=>r.id),['dolphin-0001','dolphin-0002']);
});
