import assert from 'node:assert/strict';
import {isolatedStudio} from './isolated-studio.mjs';

await isolatedStudio(process.argv[2],async({open,close})=>{
  let saved;
  for(let cycle=1;cycle<=4;cycle++){
    const {page}=await open();
    const call=(action,...args)=>page.evaluate(([a,params])=>window.desktop.profiles[a](...params),[action,args]);
    const fresh=await call('create',{name:'QA primeira janela '+cycle,group:'QA',engine:'privacy160',home:''});
    for(const id of [fresh,...(saved?[saved]:[])]){
      await call('openNormal',id);
      assert.equal((await call('list')).find(row=>row.id===id)?.open,true);
      await call('close',id);
      assert.equal((await call('list')).find(row=>row.id===id)?.open,false);
    }
    saved=fresh;
    await close();
    console.log('Ciclo '+cycle+' confirmado.');
  }
});
