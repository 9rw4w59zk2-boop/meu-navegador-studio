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
const {applyNormalCatalogGraphics}=await load('src/shared/normal-catalog-graphics.ts');
const {verifyDeclaredWebGL,diagnoseDeclaredWebGL}=await load('src/main/advanced-webgl-probe.ts');
const identity={version:1,mode:'manual',languages:[],referenceTimeZone:null,webRTC:'inherit',
 noise:['canvas','audio','webglExport'],individualNoise:['canvas','audio'],graphics:'reduced'};
const graphics={vendor:'Google Inc. (AMD)',renderer:'ANGLE (AMD)',unmaskedVendor:'Google Inc. (AMD)',unmaskedRenderer:'ANGLE (AMD)'};

test('preset reforçada não substitui o WebGL escolhido; Canvas/Audio preservados',()=>{
 const prior=structuredClone(identity);
 const actual=applyNormalCatalogGraphics(identity,graphics);
 assert.deepEqual(actual.noise,['canvas','audio']);
 assert.deepEqual(actual.individualNoise,['canvas','audio']);
 assert.equal(actual.graphics,'reduced');
 assert.equal(actual.maskWebgl,true);
 assert.equal(actual.webglLabels.unmaskedVendor,graphics.unmaskedVendor);
 assert.equal(actual.webglLabels.unmaskedRenderer,graphics.unmaskedRenderer);
 assert.equal(actual.webglLabels.vendor,'WebKit');
 assert.equal(actual.webglLabels.renderer,'WebKit WebGL');
 assert.deepEqual(identity,prior);
});
test('probe compara os quatro rótulos em WebGL 1 e WebGL 2 e acusa extensão faltante',()=>{
 const settings=applyNormalCatalogGraphics(identity,graphics),l=settings.webglLabels;
 const good={extension:true,...l};
 const blocked={...settings,restrictions:['webgl2']};
 assert.deepEqual(verifyDeclaredWebGL(blocked,{webgl:good,webgl2:null}),[]);
 assert.match(verifyDeclaredWebGL(blocked,{webgl:good,webgl2:good})[0],/apesar do bloqueio/);
 assert.match(verifyDeclaredWebGL(settings,{webgl:good,webgl2:null})[0],/indisponível/);
 assert.deepEqual(verifyDeclaredWebGL(settings,{webgl:good,webgl2:good}),[]);
 assert.deepEqual(verifyDeclaredWebGL(settings,{webgl:{...good,extension:false},webgl2:good}),[
  'webgl: WEBGL_debug_renderer_info indisponível']);
 assert.deepEqual(verifyDeclaredWebGL(settings,{webgl:good,webgl2:{...good,unmaskedRenderer:'outra'}}),[
  'webgl2: unmaskedRenderer divergente']);
});

test('falha e timeout do diagnóstico retornam avisos independentes da abertura',async()=>{
 const settings=applyNormalCatalogGraphics(identity,graphics);
 assert.deepEqual(await diagnoseDeclaredWebGL(settings,async()=>{throw Error();}),['leitura indisponível']);
 assert.deepEqual(await diagnoseDeclaredWebGL(settings,()=>new Promise(()=>{}),5),['medição expirou']);
});
