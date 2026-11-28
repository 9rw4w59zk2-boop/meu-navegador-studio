import assert from 'node:assert/strict';
import test from 'node:test';
import {EventEmitter} from 'node:events';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {build} from 'esbuild';

const require=createRequire(import.meta.url);
async function load(entry,overrides){
  const {outputFiles}=await build({entryPoints:[entry],bundle:true,write:false,platform:'node',format:'cjs',packages:'external'});
  const module={exports:{}};
  new Function('module','exports','require','__dirname',outputFiles[0].text)(
    module,module.exports,id=>overrides[id]??require(id),resolve('dist'));
  return module.exports;
}

test('Inspector settles replaced requests and isolates late replies and cancellations',async()=>{
  const {serveNormalInspector}=await load('src/main/normal-inspector.ts',{
    'node:fs/promises':{...require('node:fs/promises'),readFile:async()=>Buffer.from('/* fixture */')}
  });
  const inspector=await serveNormalInspector('qa',async()=>[],()=>undefined,'160.0.8176.0',{});
  try{
    const first=inspector.verifyBeforeNavigation('about:blank',false);
    const second=inspector.verifyBeforeNavigation('about:blank',false);
    assert.equal(await Promise.race([first.completed,delay(1000,'pending',{ref:false})]),false);
    assert.notEqual(first.url,second.url);
    assert.equal((await fetch(first.url,{method:'POST'})).status,404);
    first.cancel();
    const pending=await Promise.race([second.completed,delay(20,'pending')]);
    assert.equal(pending,'pending');
    second.cancel();
    assert.equal(await second.completed,false);
    const third=inspector.verifyBeforeNavigation('about:blank',false);
    inspector.close();
    assert.equal(await third.completed,false);
    assert.throws(()=>inspector.verifyBeforeNavigation('about:blank',false),/encerrado/);
  }finally{inspector.close();}
});

test('Windows close coalesces concurrent requests and accepts a confirmed process exit',{skip:process.platform!=='win32'},async()=>{
  const child=Object.assign(new EventEmitter(),{pid:42});
  const replies=[];
  const {normalBrowser}=await load('src/main/normal-browser.ts',{
    'node:child_process':{spawn:()=>child,execFile:(_file,_args,_opts,callback)=>{replies.push(callback);}}
  });
  let exits=0;
  const browser=normalBrowser(process.execPath,[],process.env,()=>{exits++;});
  // A helper error with a live child must be visible and a later close must be possible.
  const failed=browser.close();
  replies.shift()(Object.assign(new Error('close timeout'),{code:5}));
  await assert.rejects(failed,/Windows: 5|close timeout/);
  const a=browser.close(),b=browser.close();
  const helpers=replies.splice(0);
  child.emit('exit',0);
  for(const reply of helpers)reply(Object.assign(new Error('window no longer exists'),{code:4}));
  const attempts=await Promise.allSettled([a,b]);
  assert.deepEqual(attempts.map(x=>x.status),['fulfilled','fulfilled']);
  assert.equal(helpers.length,1);
  await browser.close();
  assert.equal(exits,1);
});

test('abertura normal com progresso ainda exige janela confirmada e limita a repetição', {skip:process.platform!=='win32'}, async()=>{
  for(const sequence of [[8,0],[8,8],[5]]){
    const codes=[...sequence];
    const child=Object.assign(new EventEmitter(),{pid:42});
    const {normalBrowser}=await load('src/main/normal-browser.ts',{
      'node:child_process':{spawn:()=>child,execFile:(_file,_args,_opts,cb)=>{
        assert.ok(codes.length,'tentativa excedente');
        const code=codes.shift();
        cb(code?Object.assign(Error('janela pendente'),{code}):null,'','');
      }}
    });
    const browser=normalBrowser(process.execPath,[],process.env,()=>{});
    if(sequence.at(-1)===0)await browser.ready();
    else await assert.rejects(browser.ready(),/não apresentou uma janela/);
    assert.equal(codes.length,0);
  }
});

test('abertura aceita somente o registro novo e completo do próprio perfil',async()=>{
  const id='/devtools/browser/01234567-89ab-cdef-0123-456789abcdef';
  const prior='5001\n'+id;
  const records=[prior,'5002\n','65536\n'+id,'5002\n'+id];
  const child=Object.assign(new EventEmitter(),{exitCode:null,signalCode:null});
  const {waitForProfileEndpoint}=await load('src/main/profile-endpoint.ts',{
    'node:fs/promises':{readFile:async(file)=>{assert.equal(file,'perfil/DevToolsActivePort');return records.shift();}}
  });
  assert.equal(await waitForProfileEndpoint('perfil/DevToolsActivePort',prior,child,Date.now()+3000),'ws://127.0.0.1:5002'+id);
  assert.equal(child.listenerCount('error'),0);
  child.exitCode=1;
  await assert.rejects(waitForProfileEndpoint('perfil/DevToolsActivePort',prior,child,Date.now()+3000),/encerrou/);
});

test('falha nativa informa código e linha sem repassar o stderr do Chromium',{skip:process.platform!=='win32'},async()=>{
  const {PassThrough}=await import('node:stream');
  const stderr=new PassThrough();
  const child=Object.assign(new EventEmitter(),{pid:42,exitCode:null,stderr});
  let reply;
  const {normalBrowser}=await load('src/main/normal-browser.ts',{
    'node:child_process':{spawn:()=>child,execFile:(_file,_args,_options,callback)=>{reply=callback;}}
  });
  const browser=normalBrowser(process.execPath,[],{...process.env,STUDIO_QA_NATIVE_DIAGNOSTICS:'1'},()=>{});
  const ready=browser.ready();
  stderr.write('[FATAL:base/feature_list.cc:466] QA_PRIVATE_SENTINEL');
  child.exitCode=0x80000003;child.emit('exit',child.exitCode);
  reply(Object.assign(new Error('QA_PRIVATE_SENTINEL'),{code:4}));
  await assert.rejects(ready,error=>{
    assert.match(error.message,/0x80000003, feature_list\.cc:466/);
    assert.doesNotMatch(error.message,/QA_PRIVATE_SENTINEL/);
    return true;
  });
});
test('encerramento nativo libera a abertura mesmo com a conexão ainda pendente',async()=>{
  const {whileBrowserIsAlive}=await load('src/main/profile-endpoint.ts',{});
  const child=Object.assign(new EventEmitter(),{exitCode:null,signalCode:null});
  const connecting=whileBrowserIsAlive(child,()=>new Promise(()=>{}));
  child.exitCode=1;child.emit('exit',1);
  await assert.rejects(connecting,/encerrou durante a conexão/);
  assert.equal(child.listenerCount('exit'),0);
});
