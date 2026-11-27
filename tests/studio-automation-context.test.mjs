import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtemp,mkdir,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {build} from 'esbuild';

const root=process.cwd();await mkdir(join(root,'test-results'),{recursive:true});
const temporary=await mkdtemp(join(root,'test-results','studio-context-test-'));
const control={runtime:null};
globalThis.__studioContextTest={temporary,control};
after(async()=>{delete globalThis.__studioContextTest;await rm(temporary,{recursive:true,force:true});});
const output=join(temporary,'context.cjs');
await build({stdin:{contents:`export {ExternalEngine} from './src/main/external-engine';
  export {Browser} from './src/main/advanced/browser';
  export {abrirNavegador} from './src/main/advanced/native-profiles';
  export {BrowserUnavailableError,isBrowserUnavailableError} from './src/main/automation-lifecycle';`,resolveDir:root,loader:'ts'},
  outfile:output,bundle:true,platform:'node',format:'cjs',packages:'external',logLevel:'silent',plugins:[{name:'synthetic-electron',setup(b){
    b.onResolve({filter:/^electron$/},()=>({path:'electron',namespace:'fixture'}));
    b.onResolve({filter:/^\.\/(runtime|store)$/},a=>a.importer.replaceAll('\\','/').endsWith('/advanced/native-profiles.ts')?{path:a.path,namespace:'fixture'}:undefined);
    b.onLoad({filter:/.*/,namespace:'fixture'},a=>({loader:'js',contents:a.path==='electron'?`
      export const app={getPath:()=>globalThis.__studioContextTest.temporary,isPackaged:false,getAppPath:()=>globalThis.__studioContextTest.temporary};
      export const safeStorage={},net={},session={},dialog={},BrowserWindow=class{},WebContentsView=class{};`
      :a.path==='./runtime'?`export const runtime=()=>globalThis.__studioContextTest.control.runtime;export const parentWindow=()=>({isDestroyed:()=>false});`
      :`export const store={config:{manterAtivas:false},sitesPorPerfil:{},sitesExtras:{}};`}));
  }}]});
const require=createRequire(import.meta.url);
const {ExternalEngine,Browser,abrirNavegador,isBrowserUnavailableError}=require(output);

class FakeContext extends EventEmitter {
  closed=false;created=0;closeCalls=0;
  transport=Object.assign(new EventEmitter(),{live:true,isConnected(){return this.live;}});
  browser(){return this.transport;}
  isClosed(){return this.closed;}
  pages(){return [];}
  async newPage(){this.created++;if(this.closed||!this.transport.live)throw Error('Target page, context or browser has been closed');return {isClosed:()=>false};}
  async close(){this.closeCalls++;this.closed=true;this.emit('close');this.transport.live=false;this.transport.emit('disconnected');}
}
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return{promise,resolve};};
function engineFixture(){
  const id=randomUUID(),store={workspace:'advanced',directory:temporary,get:value=>{assert.equal(value,id);return{id,engine:'privacy160'};}};
  const engine=new ExternalEngine(store,()=>{},()=>{});
  const entry=(context,ready=Promise.resolve())=>({mode:'laboratory',state:'open',context,ready,backgroundArgs:[],controlSession:randomUUID(),requested:{version:1,mode:'automatic'},graphicsAtStartup:{}});
  control.runtime={store,profiles:{open:async()=>{},automationContext:value=>engine.automationContext(value),close:value=>engine.close(value),closeAutomation:(value,context)=>engine.closeAutomation(value,context)}};
  return {id,engine,entry};
}

test('an adapter cannot accept a context that closed before its constructor subscribed',()=>{
  const context=new FakeContext();context.closed=true;
  assert.throws(()=>new Browser(context,async()=>{}),error=>isBrowserUnavailableError(error)&&error.reason==='context-closed');
  assert.equal(context.listenerCount('close'),0);assert.equal(context.transport.listenerCount('disconnected'),0);
});

test('transport loss invalidates the adapter without claiming that the Chromium process exited',async()=>{
  const context=new FakeContext(),browser=new Browser(context,async()=>{});
  context.transport.live=false; // Event delivery can lag behind the underlying connection state.
  assert.equal(browser.connected,false);
  assert.equal(browser.disconnectReason,'connection-lost');
  await assert.rejects(browser.newPage(),error=>isBrowserUnavailableError(error)&&error.reason==='connection-lost');
  assert.equal(context.created,0);assert.equal(context.closeCalls,0);
  browser.disconnect();
});

test('a delayed close from an old adapter never closes a new opening with the same UUID',async()=>{
  const {engine,id,entry}=engineFixture(),oldContext=new FakeContext(),newContext=new FakeContext();
  engine.running.set(id,entry(oldContext));
  const oldAdapter=await abrirNavegador(id);
  await oldContext.close();engine.running.set(id,entry(newContext));
  await oldAdapter.close();
  assert.equal(newContext.closeCalls,0,'the old UUID-only callback used to close the replacement context');
  assert.equal(engine.running.get(id).context,newContext);
  assert.equal(await engine.automationContext(id),newContext);
});

test('a stale engine close callback cannot target a replacement entry',async()=>{
  const {engine,id,entry}=engineFixture(),oldContext=new FakeContext(),newContext=new FakeContext();
  const old=entry(oldContext),current=entry(newContext);engine.running.set(id,current);
  await engine.close(id,old);
  assert.equal(newContext.closeCalls,0);assert.equal(engine.running.get(id),current);
});

test('automationContext rejects both an already closed context and a replaced pending opening',async()=>{
  const {engine,id,entry}=engineFixture(),closed=new FakeContext();closed.closed=true;
  engine.running.set(id,entry(closed));
  await assert.rejects(engine.automationContext(id),error=>isBrowserUnavailableError(error)&&error.reason==='context-closed');
  const gate=deferred(),old=new FakeContext(),current=new FakeContext();
  engine.running.set(id,entry(old,gate.promise));
  const pending=engine.automationContext(id);
  engine.running.set(id,entry(current));gate.resolve();
  await assert.rejects(pending,error=>isBrowserUnavailableError(error)&&error.reason==='session-replaced');
  assert.equal(current.closeCalls,0);
});
