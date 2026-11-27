import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir,copyFile,writeFile,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build} from 'esbuild';

async function load(entry){
  const compiled=await build({entryPoints:[entry],bundle:true,platform:'node',format:'esm',write:false});
  return import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
}
const {ProfileStore}=await load('src/main/profile-store.ts');
const {workspaceRoot,ensureWorkspace,WorkspacePreference}=await load('src/main/workspace-paths.ts');
const {useEngine,maintainEngine}=await load('src/main/engine-usage.ts');
const {backgroundArguments}=await load('src/main/background-policy.ts');

test('background scheduling flags are opt-in for Advanced launches and never leak into Normal',()=>{
  assert.deepEqual(backgroundArguments('normal','normal'),[]);
  const args=backgroundArguments('advanced','laboratory',{keepActive:true});
  assert.deepEqual(args,['--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']);
  assert.deepEqual(backgroundArguments('advanced','laboratory',{keepActive:false}),[]);
  assert.deepEqual(backgroundArguments('normal','normal'),[]);
  assert.throws(()=>backgroundArguments('normal','laboratory',{keepActive:true}),/modo Avançado/);
  assert.throws(()=>backgroundArguments('advanced','normal',{keepActive:true}),/modo Avançado/);
});

test('Normal and Advanced keep independent state even when the same UUID exists in both databases',async()=>{
  const root=await mkdtemp(join(tmpdir(),'studio-scope-test-'));
  let normal,advanced;
  try{
    const normalRoot=ensureWorkspace(root,'normal'),advancedRoot=ensureWorkspace(root,'advanced');
    normal=new ProfileStore(join(normalRoot,'perfis.sqlite'),'normal');
    const id=normal.create({name:'Perfil normal',group:'Pessoal',home:'https://example.com/',engine:'privacy160'});
    normal.close();normal=undefined;
    // Deliberately duplicate only the synthetic database to challenge isolation with an identical UUID.
    await copyFile(join(normalRoot,'perfis.sqlite'),join(advancedRoot,'perfis.sqlite'));
    normal=new ProfileStore(join(normalRoot,'perfis.sqlite'),'normal');
    advanced=new ProfileStore(join(advancedRoot,'perfis.sqlite'),'advanced');
    normal.writeProxy(id,{scheme:'http',host:'normal.invalid',port:4001},Buffer.from('synthetic-normal'));
    assert.throws(()=>normal.create({name:'Motor descontinuado',group:'',home:'',engine:'electron'}),/Chromium 160/);
    const before=normal.get(id);
    const preference=new WorkspacePreference(root);
    await Promise.all([
      Promise.resolve().then(()=>normal.create({name:'Outra janela normal',group:'Pessoal',home:'',engine:'privacy160'})),
      Promise.resolve().then(()=>advanced.writeProxy(id,{scheme:'http',host:'advanced.invalid',port:4002},Buffer.from('synthetic-advanced'))),
      Promise.resolve().then(()=>advanced.edit(id,{name:'Tarefa avançada',group:'Automação',home:'https://example.org/'})),
      Promise.resolve().then(()=>preference.select('advanced'))
    ]);
    assert.deepEqual(normal.get(id),before);
    assert.equal(advanced.get(id).name,'Tarefa avançada');
    assert.equal(normal.readProxy(id).endpoint.host,'normal.invalid');
    assert.equal(advanced.readProxy(id).endpoint.host,'advanced.invalid');
    assert.notEqual(normal.partition(id),advanced.partition(id));
    assert.equal(normal.partition(id),'persist:perfil-'+id);
    assert.notEqual(normal.bindingId(id),advanced.bindingId(id));
    assert.notEqual(normal.sharedLockId(id),advanced.sharedLockId(id));
    assert.equal(normal.sharedLockId(id),id);
    assert.notEqual(normal.directory,advanced.directory);
    preference.select('normal');
    assert.equal(advanced.get(id).name,'Tarefa avançada');
    advanced.markDeleting(id);advanced.finishDeletion(id);
    assert.equal(advanced.list().length,0);
    assert.equal(normal.get(id).name,'Perfil normal');
    assert.equal(normal.readProxy(id).endpoint.host,'normal.invalid');
    assert.equal(new WorkspacePreference(root).current(),'normal');
  }finally{normal?.close();advanced?.close();await rm(root,{recursive:true,force:true});}
});

test('shared engine cannot be repaired or removed while either workspace holds it',async()=>{
  const root=await mkdtemp(join(tmpdir(),'studio-engine-use-test-'));
  try{
    const engineDir=join(root,'engine');await mkdir(engineDir);
    const binary=join(engineDir,'chrome.exe');await writeFile(binary,'synthetic engine');
    const alias=join(root,'alias');await symlink(engineDir,alias,process.platform==='win32'?'junction':'dir');
    const closeNormal=useEngine(binary),closeAdvanced=useEngine(join(alias,'chrome.exe'));
    assert.throws(()=>maintainEngine(binary),/Normal e Avançado/);
    closeNormal();closeNormal();
    assert.throws(()=>maintainEngine(binary),/Normal e Avançado/);
    closeAdvanced();
    const finishRepair=maintainEngine(binary);
    assert.throws(()=>useEngine(binary),/reparo/);
    finishRepair();
    useEngine(binary)();
  }finally{await rm(root,{recursive:true,force:true});}
});

test('mode selection is explicit, persistent and rejects redirected advanced root',async()=>{
  const root=await mkdtemp(join(tmpdir(),'studio-roots-test-'));
  try{
    assert.equal(workspaceRoot(root,'normal'),root);
    assert.equal(workspaceRoot(root,'advanced'),join(root,'workspaces','advanced'));
    assert.throws(()=>workspaceRoot(root,'../normal'),/Modo/);
    const preference=new WorkspacePreference(root);
    assert.equal(preference.current(),'normal');
    preference.select('advanced');
    assert.equal(new WorkspacePreference(root).current(),'advanced');
    assert.throws(()=>preference.select('all'),/Modo/);
    const elsewhere=join(root,'synthetic-destination');await mkdir(elsewhere);
    await symlink(elsewhere,join(root,'workspaces'),process.platform==='win32'?'junction':'dir');
    assert.throws(()=>ensureWorkspace(root,'advanced'),/redirecionada/);
  }finally{await rm(root,{recursive:true,force:true});}
});
