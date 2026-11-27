import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {installationBlock,downloadMetrics} from '../src/main/studio/update-policy.mjs';
const valid={packaged:true,platform:'win32',configured:true,runtimeEntries:0};
test('somente instalação Windows configurada',()=>{assert.equal(installationBlock(valid),null);for(const p of [{packaged:false},{platform:'linux'},{configured:false}])assert.ok(installationBlock({...valid,...p}));});
test('motores avulsos impedem atualização',()=>assert.match(installationBlock({...valid,runtimeEntries:1}),/motores/));
test('progresso normalizado',()=>{assert.deepEqual(downloadMetrics({percent:101,transferred:10,total:20,bytesPerSecond:5}),{percent:100,bytes:10,total:20,speed:5});assert.deepEqual(downloadMetrics({percent:NaN,transferred:-1}),{percent:0,bytes:0,total:0,speed:0});});

test('verificação da release recusa argumentos fragmentados pelo PowerShell antes de abrir o Studio',()=>{
  const run=spawnSync(process.execPath,['tests/release-checks/catalog-windows.mjs','__executavel_qa_inexistente__',...'--exigir-lote'],{
    encoding:'utf8',timeout:10000
  });
  assert.equal(run.status,1);
  assert.match(run.stderr,/Argumento de validação desconhecido/);
});
