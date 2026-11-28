import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';

const result=await build({entryPoints:['src/main/automation-control-audit.ts'],
 platform:'node',bundle:true,format:'cjs',packages:'external',write:false});
const mod={exports:{}};
new Function('module','exports','require',result.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url));
const {auditControlFlags}=mod.exports;

test('porta de depuração automática explica webdriver no Chromium',()=>{
 const v=auditControlFlags(['--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','about:blank']);
 assert.equal(v.remoteDebuggingAutoPort,true);
 assert.equal(v.expectedWebdriverFromChromiumFlags,true);
 assert.equal(v.headless,false);
 assert.equal(v.cdPConnection,'connectOverCDP');
});
test('Chromium direto sem essas flags não possui sinal de automação no diagnóstico',()=>{
 const v=auditControlFlags(['--user-data-dir=perfil','about:blank']);
 assert.equal(v.expectedWebdriverFromChromiumFlags,false);
 assert.equal(v.remoteDebuggingAutoPort,false);
});
test('identifica pipe, headless e enable-automation independentemente',()=>{
 assert.equal(auditControlFlags(['--remote-debugging-pipe']).expectedWebdriverFromChromiumFlags,true);
 assert.equal(auditControlFlags(['--headless=new']).headless,true);
 assert.equal(auditControlFlags(['--enable-automation']).enableAutomation,true);
 assert.equal(auditControlFlags(['--remote-debugging-port=12345']).remoteDebuggingAutoPort,false);
});
