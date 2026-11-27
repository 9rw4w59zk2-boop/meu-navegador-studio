import type {Page,Response} from 'playwright-core';
import {httpsAddress} from '../shared/address';
import type {CheckerVisit} from '../shared/external-inspector';

// Observe the top-level navigation in the profile. No page content or site
// scores are read. Only the origin of the requested URL enters the report.
export async function bindChecker(inspector:Page,inspectorURL:string,active:()=>boolean){
  let release:(()=>void)|undefined;
  let generation=0;
  inspector.once('close',()=>{generation++;release?.();});
  await inspector.exposeBinding('openProfileChecker',async({frame},input:unknown)=>{
    if(frame!==inspector.mainFrame() || frame.url()!==inspectorURL || !active())throw Error('Inspector fechado.');
    const url=httpsAddress(input);
    if(!url)throw Error('Informe um endereço HTTPS sem credenciais.');
    const current=++generation;
    release?.();
    const visit:CheckerVisit={origin:url.origin,startedAt:new Date().toISOString(),http:null,state:'abrindo'};
    const publish=async(state:CheckerVisit['state'])=>{
      visit.state=state;
      if(current!==generation || inspector.isClosed() || !active())return;
      await inspector.evaluate(({report,source})=>{
        if(location.href===source)window.dispatchEvent(new CustomEvent('perfil-verificador',{detail:report}));
      },{report:{...visit},source:inspectorURL}).catch(()=>{ /* The Inspector may close during navigation. */ });
    };
    await publish('abrindo');
    const tab=await inspector.context().newPage();
    if(current!==generation || !active()){await tab.close();return;}
    let ended=false,loaded=false;
    const response=(r:Response)=>{
      if(r.request().isNavigationRequest() && r.frame()===tab.mainFrame() && new URL(r.url()).origin===url.origin)
        visit.http=r.status();
    };
    const cleanup=()=>{
      ended=true;
      tab.off('response',response);tab.off('crash',crash);tab.off('close',close);
      tab.off('framenavigated',leave);
    };
    const crash=()=>{cleanup();void publish('renderizador encerrou');};
    const close=()=>{cleanup();if(!loaded)void publish('aba fechada');};
    // Once the user navigates on, future failures belong to another document.
    const leave=(frame:import('playwright-core').Frame)=>{if(loaded && frame===tab.mainFrame())cleanup();};
    release=cleanup;
    tab.on('response',response);tab.once('crash',crash);tab.once('close',close);tab.on('framenavigated',leave);
    try{
      const r=await tab.goto(url.href,{waitUntil:'domcontentloaded',timeout:25000});
      if(ended)return;
      loaded=true;
      if(!r || new URL(r.url()).origin!==url.origin){cleanup();await publish(r?'redirecionado':'falha de navegação');return;}
      visit.http=r.status();
      await publish(r.ok()?'documento carregado':'erro HTTP');
    }catch{
      if(!ended){loaded=true;await publish('falha de navegação');}
    }
  });
}
