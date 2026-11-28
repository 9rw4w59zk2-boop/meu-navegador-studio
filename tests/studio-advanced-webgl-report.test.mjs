import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';

async function load(entry){
  const built=await build({entryPoints:[entry],platform:'node',bundle:true,format:'cjs',packages:'external',write:false});
  const module={exports:{}};
  new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,createRequire(import.meta.url));
  return module.exports;
}
const {assessAdvancedWebGLBatch}=await load('src/main/advanced-webgl-report.ts');
const labels={vendor:'WebKit',renderer:'WebKit WebGL',unmaskedVendor:'GPU Vendor',unmaskedRenderer:'ANGLE (Test GPU)'};
function rows(){
  return Array.from({length:10},(_,i)=>({
    profileId:'profile-'+i,name:'Advanced '+i,fingerprint:'dolphin-'+i,
    requested:{webglLabels:labels},
    observed:{webgl:{extension:true,...labels},webgl2:{extension:true,...labels}},
    observationStatus:'medido pelo Chromium'
  }));
}
test('lote 10 com UUID e referências exclusivos, WebGL1/2 conforme',()=>{
 const report=assessAdvancedWebGLBatch(rows());
 assert.equal(report.status,'pass');assert.equal(report.summary.verifiedProfiles,10);
 assert.equal(report.summary.uniqueFingerprints,10);assert.equal(report.summary.uniqueProfileIds,10);
 assert.deepEqual(report.profiles[0].issues,[]);
});
test('não aprova dois perfis com a mesma fingerprint de catálogo',()=>{
 const sample=rows();sample[3].fingerprint=sample[2].fingerprint;
 assert.equal(assessAdvancedWebGLBatch(sample).status,'fail');
 assert.match(assessAdvancedWebGLBatch(sample).summary.issues.join(','),/repetida/);
});
test('lote com nove perfis reprova sem inventar décimo',()=>{
 const report=assessAdvancedWebGLBatch(rows().slice(0,9));
 assert.equal(report.status,'fail');assert.equal(report.summary.reportedProfiles,9);
});
test('um rótulo divergente em WebGL2 reprova e informa valor real',()=>{
 const sample=rows();sample[7].observed.webgl2.unmaskedRenderer='GPU inesperada';
 const report=assessAdvancedWebGLBatch(sample);
 assert.equal(report.status,'fail');assert.equal(report.summary.verifiedProfiles,9);
 assert.match(report.profiles[7].issues.join(' '),/GPU inesperada/);
});
test('sem leitura real ou extensão WebGL não pode ser aprovado',()=>{
 const sample=rows();sample[0].observed=null;sample[1].observed.webgl.extension=false;
 const report=assessAdvancedWebGLBatch(sample);
 assert.equal(report.status,'fail');assert.equal(report.summary.verifiedProfiles,8);
 assert.match(report.profiles[1].issues.join(' '),/indisponível/);
});
