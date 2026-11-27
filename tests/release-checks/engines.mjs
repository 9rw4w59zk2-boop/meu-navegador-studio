import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {isolatedStudio} from './isolated-studio.mjs';

const binary=process.argv[2];
assert.ok(binary,'Informe o executável do Studio.');
const pinned=JSON.parse(await readFile('resources/engine-packages/bundled.json','utf8'));
const releases=JSON.parse(await readFile('resources/engine-packages/privacy160-releases.json','utf8'));
assert.equal(pinned.length,1);
const [release]=pinned;
assert.equal(releases.find(item=>item.id===release)?.version,'160.0.8176.0');
await isolatedStudio(binary,async({open,close})=>{
  let {page,catalog}=await open();
  const priorVisits=new Map();
  const call=(action,input)=>page.evaluate(([a,i,key])=>window.desktop.compatibilityEngine(a,i,key),[action,input,release]);
  const counts=()=>page.evaluate(()=>window.desktop.workspace.running());
  const status=await call('status');
  assert.ok(status.installed);
  assert.equal(status.version,'160.0.8176.0');
  const ids=[];
  for(let i=0;i<10;i++){
    const name='QA ciclo do Inspector '+(i+1);
    const state=await call('create',{name,home:''});
    ids.push(state.profiles.find(row=>row.name===name).id);
  }
  assert.equal(new Set(ids).size,10);
  for(let cycle=1;cycle<=2;cycle++){
    if(cycle>1)({page}=await open());
    const saved=await call('status');
    assert.ok(ids.every(id=>saved.profiles.some(row=>row.id===id&&!row.open)));
    for(const id of ids)await call('open',id);
    assert.equal((await counts()).normal,10);
    for(const id of ids)await call('inspect',id);
    assert.equal((await counts()).normal,10);
    await assert.rejects(call('remove'),/Feche|em uso|livre|manuten/i);
    for(const id of [...ids].reverse())await call('close',id);
    assert.equal((await counts()).normal,0);
    for(const id of ids){
      const history=new DatabaseSync(join(catalog,'compatibility-profiles',release,id,'Default','History'),{readOnly:true});
      try{
        const rows=history.prepare("SELECT url FROM urls WHERE title=? AND url LIKE 'http://127.0.0.1:%'").all('Inspector · Abertura normal');
        const pages=new Set(rows.map(row=>row.url.split('#')[0]));
        assert.ok([...pages].some(url=>!priorVisits.get(id)?.has(url)),'O histórico não confirmou um novo documento do Inspector neste ciclo.');
        priorVisits.set(id,pages);
      }finally{history.close();}
    }
    console.log('Ciclo '+cycle+': 10 abertos, 10 verificações do Inspector confirmadas, 10 fechados.');
    await close();
  }
});
