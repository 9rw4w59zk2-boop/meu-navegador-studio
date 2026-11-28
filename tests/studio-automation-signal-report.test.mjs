import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';

const built=await build({entryPoints:['src/main/automation-signal-report.ts'],
  bundle:true,platform:'node',format:'cjs',packages:'external',write:false});
const m={exports:{}};
new Function('module','exports','require',built.outputFiles[0].text)(m,m.exports,createRequire(import.meta.url));
const {summarizeAutomationSignals}=m.exports;
const control={
 remoteDebuggingAutoPort:false,remoteDebuggingPipe:false,headless:false,
 enableAutomation:true,cdPConnection:'connectOverCDP',expectedWebdriverFromChromiumFlags:true
};
test('identifica webdriver observado e flags separadamente',()=>{
 const r=summarizeAutomationSignals(control,{webdriver:true});
 assert.equal(r.status,'measured');
 assert.equal(r.observed.webdriver,true);
 assert.equal(r.signals.find(s=>s.name==='enable-automation').state,'present');
 assert.equal(r.signals.find(s=>s.name==='remote-debugging-port=0').state,'absent');
 assert.match(r.interpretation,/não demonstra a causa/);
});
test('webdriver false não é tratado como ausência de toda automação',()=>{
 const r=summarizeAutomationSignals({...control,enableAutomation:false},{webdriver:false});
 assert.equal(r.observed.webdriver,false);
 assert.match(r.interpretation,/outros sinais/);
});
test('perfil fechado não recebe leitura falsa nem justificativa inventada',()=>{
 const r=summarizeAutomationSignals(undefined,null);
 assert.equal(r.status,'unavailable');
 assert.equal(r.observed.webdriver,null);
 assert.ok(r.signals.every(s=>s.state==='unknown'));
});
test('sem página mas com flags gera relatório parcial',()=>{
 const r=summarizeAutomationSignals(control,{});
 assert.equal(r.status,'partial');
 assert.equal(r.observed.webdriver,null);
});
