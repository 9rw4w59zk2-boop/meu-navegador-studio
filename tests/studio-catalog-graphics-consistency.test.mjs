import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';

async function load(path){
  const out=await build({entryPoints:[path],platform:'node',bundle:true,format:'cjs',packages:'external',write:false});
  const mod={exports:{}};
  new Function('module','exports','require',out.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url));
  return mod.exports;
}

const {applyNormalCatalogGraphics,diagnoseCatalogGraphicsConsistency}=await load('src/shared/normal-catalog-graphics.ts');
const {verifyWebGpuPolicy}=await load('src/main/advanced-webgpu-policy.ts');
const graphics={vendor:'Google Inc. (AMD)',renderer:'ANGLE (AMD, Radeon RX 550)',
  unmaskedVendor:'Google Inc. (AMD)',unmaskedRenderer:'ANGLE (AMD, Radeon RX 550 Direct3D11)'};

test('catálogo com rótulos WebGL força WebGPU reduced e diagnóstico coerente',()=>{
  const identity=applyNormalCatalogGraphics({
    version:1,mode:'manual',languages:[],referenceTimeZone:null,webRTC:'inherit',
    noise:['canvas','audio','webglExport'],individualNoise:['canvas','audio'],graphics:'reduced',
  },graphics);
  const d=diagnoseCatalogGraphicsConsistency(identity);
  assert.equal(identity.graphics,'reduced');
  assert.equal(d.webgpuPolicy,'reduced');
  assert.equal(d.contradictory,false);
  assert.match(d.diagnosis,/Reduzido/);
});

test('política Real + rótulos declarados é marcada contraditória (sem reescrever fingerprint)',()=>{
  const d=diagnoseCatalogGraphicsConsistency({
    version:1,mode:'manual',languages:[],referenceTimeZone:null,webRTC:'inherit',
    maskWebgl:true,webglLabels:{
      vendor:'WebKit',renderer:'WebKit WebGL',
      unmaskedVendor:graphics.unmaskedVendor,unmaskedRenderer:graphics.unmaskedRenderer,
    },
  });
  assert.equal(d.contradictory,true);
  assert.equal(d.webgpuPolicy,'real');
  assert.match(d.diagnosis,/contraditória|Real/);
});

test('verifyWebGpuPolicy não inventa adaptadores; só compara política × leitura',()=>{
  const reduced=applyNormalCatalogGraphics({
    version:1,mode:'manual',languages:[],referenceTimeZone:null,webRTC:'inherit',
  },graphics);
  assert.deepEqual(verifyWebGpuPolicy(reduced,{available:true,info:{vendor:'',architecture:'',device:'',description:''}}),[]);
  assert.match(
    verifyWebGpuPolicy(reduced,{available:true,info:{vendor:'nvidia',architecture:'ampere',device:'',description:''}})[0],
    /ainda exposta/
  );
  assert.match(
    verifyWebGpuPolicy({...reduced,graphics:undefined,restrictions:['webgpu']},{available:true,info:{vendor:'x',architecture:'',device:'',description:''}})[0],
    /apesar do bloqueio/
  );
});
