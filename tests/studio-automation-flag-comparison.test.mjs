import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
const bundled=await build({entryPoints:['src/main/individual-control.ts'],platform:'node',format:'cjs',bundle:true,write:false});
const mod={exports:{}};
new Function('module','exports','require',bundled.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url));
const {startIndividualControl}=mod.exports;
function abortBeforeSpawn(){
 const traces=[];
 const spawn=args=>{
   traces.push(args);
   throw Error('Laboratorio: interromper antes de criar processo');
 };
 return {spawn,traces};
}
test('configuração padrão mantém declaração de automação',async()=>{
 const {spawn,traces}=abortBeforeSpawn();
 await assert.rejects(startIndividualControl(spawn,async()=>{}),/Falha ao iniciar/);
 assert.ok(traces[0].includes('--enable-automation'));
 assert.ok(traces[0].some(v=>v.startsWith('--remote-debugging-port=')));
});
test('opção experimental omite somente declaração de automação',async()=>{
 const {spawn,traces}=abortBeforeSpawn();
 await assert.rejects(startIndividualControl(spawn,async()=>{},{declareAutomation:false}),/Falha ao iniciar/);
 assert.ok(!traces[0].includes('--enable-automation'));
 assert.ok(traces[0].includes('--remote-debugging-address=127.0.0.1'));
 assert.ok(traces[0].some(v=>v.startsWith('--remote-debugging-port=')));
});
