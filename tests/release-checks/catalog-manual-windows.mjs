import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
import {isolatedStudio} from './isolated-studio.mjs';

const releaseIds=JSON.parse(await readFile('resources/engine-packages/bundled.json','utf8'));
const engine=releaseIds.find(id=>id.startsWith('privacy160-'));
const samples=new Map(),pending=new Set();
const server=createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.url==='/worker.js'){
    res.setHeader('Content-Type','application/javascript');
    return res.end('postMessage([navigator.hardwareConcurrency,navigator.deviceMemory]);');
  }
  if(!/^\/(sample|receipt)\/[0-9a-f-]{36}\/[01]$/.test(req.url)){res.writeHead(404);return res.end();}
  const key=req.url.split('/').slice(2).join('/');
  if(!pending.has(key)){res.writeHead(404);return res.end();}
  if(req.method==='GET'&&req.url.startsWith('/sample/')){
    res.setHeader('Content-Type','text/html');
    return res.end(`<!doctype html><script>
      const value={cpu:navigator.hardwareConcurrency,ram:navigator.deviceMemory,screen:[screen.width,screen.height],ua:navigator.userAgent};
      const worker=new Worker('/worker.js');
      worker.onmessage=async e=>{
        value.worker=e.data;worker.terminate();
        const gl=document.createElement('canvas').getContext('webgl2'),ext=gl?.getExtension('WEBGL_debug_renderer_info');
        const gpu=await navigator.gpu?.requestAdapter();
        value.gl=gl?.getParameter(gl.MAX_TEXTURE_SIZE)??null;
        value.renderer=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):null;
        value.storage=gpu?.limits.maxStorageBufferBindingSize??null;
        await fetch(location.pathname.replace('/sample/','/receipt/'),{method:'POST',body:JSON.stringify(value)});
      };
    </script>`);
  }
  if(req.method!=='POST'||!req.url.startsWith('/receipt/')){res.writeHead(405);return res.end();}
  let payload='';req.on('data',chunk=>{if(payload.length<2500)payload+=chunk;});
  req.on('end',()=>{try{samples.set(key,{...JSON.parse(payload),httpUA:req.headers['user-agent']});}catch{/* Missing receipt fails the check. */}res.writeHead(204);res.end();});
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
try{await isolatedStudio(process.argv[2],async({open,close})=>{
  let {page,catalog}=await open();
  const profiles=(name,...args)=>page.evaluate(([m,a])=>window.desktop.profiles[m](...a),[name,args]);
  const pool=await page.evaluate(()=>window.desktop.checkFingerprintCatalog('primary'));
  assert.equal(pool.version,'160.0.8176.0');
  console.log('Seleção individual: Chromium '+pool.version+' · '+pool.manualRecords+' registros, '+pool.manualPairs+' pares.');
  const representatives=new Map();
  for(const row of pool.eligible){
    const bounds=row.manual.limits;
    if(bounds)representatives.set(bounds.cpu+'/'+bounds.memory,row);
  }
  assert.ok(representatives.size>=10,'Menos de dez pares aplicáveis neste motor e hardware.');
  const choices=[...representatives.values()].slice(0,10),created=[];
  const unsupported=pool.eligible.find(row=>!row.manual.limits);
  for(const [index,row] of choices.entries()){
    await page.getByRole('button',{name:'Novo perfil',exact:true}).click();
    const form=page.locator('dialog.profile-editor');
    const name='QA individual '+String(index+1).padStart(2,'0');
    await form.getByLabel('Nome do perfil').fill(name);
    await form.getByLabel('Motor do perfil').selectOption('privacy160');
    await form.getByLabel('Fingerprint do catálogo').selectOption('manual');
    const selector=form.getByLabel('Registro',{exact:true});
    if(index===0&&unsupported){
      await selector.selectOption(unsupported.id);
      await form.getByRole('button',{name:'Criar',exact:true}).click();
      await form.getByRole('alert').first().waitFor();
      assert.equal((await profiles('list')).length,0,'Um registro incompatível foi gravado.');
    }
    await selector.selectOption(row.id);
    await form.getByRole('button',{name:'Criar',exact:true}).click();
    await form.waitFor({state:'hidden'});
    const profile=(await profiles('list')).find(p=>p.name===name);
    assert.equal(profile?.catalogReference,row.id);
    assert.deepEqual((await profiles('getIdentity',profile.id)).hardware,row.manual.limits);
    created.push({id:profile.id,row});
  }
  const first=new Map();
  for(let pass=0;pass<2;pass++){
    if(pass){await close();({page,catalog}=await open());}
    const saved=await profiles('list');
    for(const {id,row} of created){
      const key=id+'/'+pass;pending.add(key);
      assert.equal(saved.find(p=>p.id===id)?.catalogReference,row.id);
      assert.deepEqual((await profiles('getIdentity',id)).hardware,row.manual.limits);
      await profiles('openNormal',id);
      try{
        await promisify(execFile)(join(catalog,'managed-engines',engine,'chrome.exe'),
          ['--user-data-dir='+join(catalog,'chromium160-profiles',id),'http://127.0.0.1:'+server.address().port+'/sample/'+key],{windowsHide:true,timeout:15000});
        const deadline=Date.now()+20000;
        while(!samples.has(key)&&Date.now()<deadline)await wait(100);
        const s=samples.get(key);assert.ok(s,'Página sem medição: '+row.id);
        assert.deepEqual([s.cpu,s.ram],[row.manual.limits.cpu,row.manual.limits.memory],row.id);
        assert.deepEqual(s.worker,[s.cpu,s.ram],'Worker divergiu da janela');
        assert.deepEqual(s.screen,[pool.native.width,pool.native.height]);
        assert.equal(s.ua,s.httpUA);assert.ok(s.ua.includes('Chrome/'+pool.version.split('.')[0]+'.'));
        assert.deepEqual([s.gl,s.renderer,s.storage],[pool.graphics.texture,pool.graphics.webglRenderer,pool.graphics.storage]);
        if(pass)assert.deepEqual(s,first.get(id));else first.set(id,s);
      }finally{pending.delete(key);await profiles('close',id);}
    }
  }
  const seen=new Set([...first.values()].map(x=>x.cpu+'/'+x.ram));
  assert.equal(seen.size,10);
  console.log('10 seleções individuais, 20 aberturas, JS e worker concordantes; pares observados CPU/GiB: '+[...seen].join(', '));
});}finally{server.closeAllConnections();await new Promise(ok=>server.close(ok));}
