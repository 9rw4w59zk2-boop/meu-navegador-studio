import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';

const out=await build({entryPoints:['src/shared/normal-catalog-graphics.ts'],bundle:true,platform:'node',
  format:'cjs',packages:'external',write:false});
const m={exports:{}};
new Function('module','exports','require',out.outputFiles[0].text)(m,m.exports,createRequire(import.meta.url));
const {applyNormalCatalogGraphics}=m.exports;
const base={version:1,mode:'manual',languages:['pt-BR'],referenceTimeZone:null,webRTC:'altered',
  hardware:{cpu:8,memory:8},noise:['audio'],graphics:'compatible',nativeWebglInfo:true};
test('Native WebGL receives the selected Dolphin reference verbatim',()=>{
  const original={vendor:'Google Inc. (AMD)',renderer:'ANGLE (AMD, Radeon)',
    unmaskedVendor:'Google Inc. (AMD)',unmaskedRenderer:'ANGLE (AMD, Radeon)'};
  const copy=structuredClone(original);
  const x=applyNormalCatalogGraphics(base,original);
  assert.deepEqual(x.webglLabels,{vendor:'WebKit',renderer:'WebKit WebGL',
    unmaskedVendor:original.unmaskedVendor,unmaskedRenderer:original.unmaskedRenderer});
  assert.equal(x.maskWebgl,true);assert.equal(x.nativeWebglInfo,undefined);
  // Catalog metadata must not silently override a Real WebGPU preference.
  assert.equal(x.graphics,undefined);assert.deepEqual(x.hardware,{cpu:8,memory:8});
  assert.deepEqual(x.noise,['audio']);assert.deepEqual(original,copy);
});
test('missing graphics and automatic mode fail closed',()=>{
 assert.throws(()=>applyNormalCatalogGraphics(base),/sem metadados/);
 assert.throws(()=>applyNormalCatalogGraphics({version:1,mode:'automatic'},
  {unmaskedVendor:'AMD',unmaskedRenderer:'ANGLE'}),/manual/);
});
test('WebGPU bloqueado permanece bloqueado sem forçar reduced',()=>{
  const blocked={...base,graphics:undefined,restrictions:['webgpu'],nativeWebglInfo:undefined,maskWebgl:undefined};
  const x=applyNormalCatalogGraphics(blocked,{
    unmaskedVendor:'Google Inc. (Intel)',unmaskedRenderer:'ANGLE (Intel)',
    vendor:'Google Inc. (Intel)',renderer:'ANGLE (Intel)',
  });
  assert.equal(x.graphics,undefined);
  assert.deepEqual(x.restrictions,['webgpu']);
  assert.equal(x.maskWebgl,true);
});
