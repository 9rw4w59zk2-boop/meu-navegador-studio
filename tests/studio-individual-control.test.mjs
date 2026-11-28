import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {createServer} from 'node:net';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
const source=await build({entryPoints:['src/main/individual-control.ts'],platform:'node',format:'cjs',bundle:true,write:false});
const mod={exports:{}};
new Function('module','exports','require',source.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url));
const {ownsListener,startIndividualControl}=mod.exports;
test('porta: aceita somente listener loopback do PID iniciado',()=>{
 assert.equal(ownsListener(' TCP 127.0.0.1:4000 0.0.0.0:0 LISTENING 42',4000,42),true);
 assert.equal(ownsListener(' TCP 127.0.0.1:4001 0.0.0.0:0 LISTENING 42',4000,42),false);
 for(const line of ['TCP [::]:4000 [::]:0 LISTENING 42','TCP 127.0.0.1:4000 0.0.0.0:0 LISTENING 9'])
   assert.throws(()=>ownsListener(line,4000,42),/ocupada/);
});
const win={skip:process.platform!=='win32'};
const getPort=args=>Number(args.find(a=>a.startsWith('--remote-debugging-port=')).split('=')[1]);
const spawnNode=code=>spawn(process.execPath,['-e',code],{stdio:'ignore',windowsHide:true});
function listening(args){
 assert.ok(!args.includes('--enable-automation'),'CDP individual não deve passar --enable-automation');
 assert.ok(args.some(a=>a.startsWith('--remote-debugging-port=')),'porta CDP obrigatória');
 const port=getPort(args);
 return spawnNode(`require('http').createServer((q,s)=>s.end(JSON.stringify({webSocketDebuggerUrl:'ws://127.0.0.1:${port}/devtools/browser/11111111-1111-4111-8111-111111111111'}))).listen(${port},'127.0.0.1')`);
}
test('args de controle não incluem --enable-automation',()=>{
 const args=['--remote-debugging-address=127.0.0.1','--remote-debugging-port=4000'];
 assert.equal(args.includes('--enable-automation'),false);
 assert.ok(args.some(a=>a.startsWith('--remote-debugging-port=')));
});
test('colisão real no handoff tenta outra porta, preserva o listener alheio e permite nova abertura',win,async()=>{
 const foreign=createServer(), ports=[];
 try{
  const start=args=>{const port=getPort(args);ports.push(port);
   if(ports.length===1){foreign.listen(port,'127.0.0.1');return spawnNode('setInterval(()=>{},1000)');}
   return listening(args);
  };
  const run=await startIndividualControl(start,async()=>true);
  try{assert.equal(ports.length,2);assert.notEqual(ports[0],ports[1]);assert.ok(foreign.listening);}
  finally{const exited=once(run.child,'close');run.child.kill();await exited;}
  const again=await startIndividualControl(listening,async()=>true);
  const exited=once(again.child,'close');again.child.kill();await exited;
 }finally{if(foreign.listening)await new Promise(r=>foreign.close(r));}
});
test('processo encerrado ou handshake recusado termina a tentativa sem expor endpoint',win,async()=>{
 await assert.rejects(startIndividualControl(()=>spawnNode('process.exit(1)'),async()=>true),/Falha ao iniciar/);
 let child;
 await assert.rejects(startIndividualControl(args=>(child=listening(args)),async()=>{throw Error('ws://secret');}),e=>/Falha/.test(e.message)&&!e.message.includes('ws:'));
 assert.ok(child.exitCode!==null || child.signalCode!==null);
});
