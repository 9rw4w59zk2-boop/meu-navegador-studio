import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {setTimeout as wait} from 'node:timers/promises';
import {forwardSyntheticPage,isolatedStudio} from './isolated-studio.mjs';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const seen=new Set();
const server=createServer((req,res)=>{
  if(/^\/proof\/\d+$/.test(req.url)) seen.add(req.url);
  res.setHeader('Content-Type','text/html');
  res.end('<title>QA Normal</title><script>fetch("/proof"+location.pathname)</script>');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
try{
  await isolatedStudio('--source',async({open})=>{
    const {page,catalog}=await open();
    const [engine]=JSON.parse(await readFile('resources/engine-packages/bundled.json','utf8'));
    const profiles=(method,...args)=>page.evaluate(([m,a])=>window.desktop.profiles[m](...a),[method,args]);
    const ids=[];
    try{
      for(let i=0;i<10;i++){
        const id=await profiles('create',{engine:'privacy160',name:'Normal QA '+i,group:'QA',home:''});
        ids.push(id);
        await profiles('openNormal',id);
        await forwardSyntheticPage(join(catalog,'managed-engines',engine,'chrome.exe'),join(catalog,'chromium160-profiles',id),'http://127.0.0.1:'+server.address().port+'/'+i);
      }
      for(let i=0;i<50&&seen.size!==10;i++)await wait(200);
      assert.equal(seen.size,10);
      assert.equal((await profiles('list')).filter(row=>row.open&&ids.includes(row.id)).length,10);
    }finally{
      for(const row of await profiles('list'))if(ids.includes(row.id)&&row.open) await profiles('close',row.id);
    }
    assert.equal((await profiles('list')).filter(row=>row.open).length,0);
    console.log('10 perfis Normais abertos, 10 páginas executadas e 10 perfis fechados.');
  });
}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
