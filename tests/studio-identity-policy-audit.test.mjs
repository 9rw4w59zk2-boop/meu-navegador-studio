import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';

const result=await build({entryPoints:['src/main/identity-policy-audit.ts'],platform:'node',bundle:true,format:'cjs',packages:'external',write:false});
const mod={exports:{}};
new Function('module','exports','require',result.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url));
const {auditIdentityPolicy,compareIdentityPolicies}=mod.exports;
const base={version:1,mode:'manual',languages:['pt-BR'],referenceTimeZone:'America/Sao_Paulo',webRTC:'altered',
 noise:['canvas','audio'],restrictions:[],maskWebgl:true};
test('Normal Mask com canvas/audio noise e WebGPU real é resumido fielmente',()=>{
 const x=auditIdentityPolicy(base);
 assert.equal(x.webglMetadata,'mask');assert.equal(x.webglImage,'off');
 assert.equal(x.canvas2d,'noise');assert.equal(x.audioContext,'noise');
 assert.equal(x.webgpu,'real');assert.equal(x.webRTC,'altered');
});
test('rótulos declarados têm prioridade sobre Mask no lançamento',()=>{
 const labels={vendor:'WebKit',renderer:'WebKit WebGL',unmaskedVendor:'V',unmaskedRenderer:'R'};
 const x=auditIdentityPolicy({...base,webglLabels:labels});
 assert.equal(x.webglMetadata,'declared');assert.deepEqual(x.declaredWebgl,labels);
});
test('diferencia políticas salvas sem afirmar que são valores observados',()=>{
 const ref=auditIdentityPolicy(base);
 const advanced=auditIdentityPolicy({...base,webglLabels:{vendor:'WebKit',renderer:'WebKit WebGL',unmaskedVendor:'V',unmaskedRenderer:'R'}});
 const diff=compareIdentityPolicies(ref,advanced);
 assert.deepEqual(diff.map(x=>x.field),['webglMetadata']);
});
test('modo automático não herda opções do perfil manual',()=>{
 assert.equal(auditIdentityPolicy({version:1,mode:'automatic'}).mode,'automatic');
});
