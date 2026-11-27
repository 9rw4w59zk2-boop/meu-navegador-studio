import test from 'node:test';
import assert from 'node:assert/strict';
import {cpuPercent, parseNvidia, createHostTelemetry} from '../src/main/studio/host-telemetry.mjs';
const cpu = (user, idle) => [{model:'Teste',times:{user,nice:0,sys:0,idle,irq:0}}];
test('CPU: primeira amostra e contadores inválidos não inventam uso', () => {
  assert.equal(cpuPercent(null,cpu(0,0)),null);
  assert.equal(cpuPercent(cpu(1,3),cpu(0,4)),null);
  assert.equal(cpuPercent(cpu(0,0),cpu(20,80)),20);
});
test('GPU: preserva valores indisponíveis e múltiplos adaptadores', () => {
  assert.deepEqual(parseNvidia('GPU A, 35, 100, 8192, 60\nGPU B, N/A, N/A, 4096, [Not Supported]'), [
    {name:'GPU A',utilizationPercent:35,vramUsedMiB:100,vramTotalMiB:8192,temperatureC:60},
    {name:'GPU B',utilizationPercent:null,vramUsedMiB:null,vramTotalMiB:4096,temperatureC:null}]);
  assert.deepEqual(parseNvidia('erro'),[]);
});
test('telemetria: cache de GPU, CPU incremental, RAM e falhas', async () => {
  let t=0, reads=0, count=0;
  const sample=createHostTelemetry({readCpus:()=>cpu(count*30,count++*70),totalmem:()=>1000,freemem:()=>400,now:()=>t,readGpu:async()=>{if(++reads>1)throw Error('offline');return [{name:'A'}];}});
  const first=await sample(); assert.equal(first.cpu.utilizationPercent,null); assert.equal(first.memory.usedBytes,600);
  t=1000; assert.equal((await sample()).cpu.utilizationPercent,30); assert.equal(reads,1);
  t=6000; assert.deepEqual((await sample()).gpus,[]); assert.equal(reads,2);
});
