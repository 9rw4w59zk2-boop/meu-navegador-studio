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
