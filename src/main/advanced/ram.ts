import os from 'node:os';
import type { Browser } from './browser';
export const usoRam=()=>{const total=os.totalmem(),usada=total-os.freemem();return {usada,total,porcentagem:Math.round(usada/total*100)};};
export interface ResultadoLimpeza {antes:number;depois:number;liberado:number;programas:number}
let running:Promise<ResultadoLimpeza>|undefined;
/** Coleta apenas memória descartável dos renderers dos perfis deste modo. */
export function limparRam(browsers:Browser[]):Promise<ResultadoLimpeza> {
  return running??= (async()=>{
    const before=usoRam();let programas=0;
    for(const browser of browsers) for(const page of await browser.pages()) {
      const cdp=await page.createCDPSession().catch(()=>null);if(!cdp)continue;
      try {await cdp.send('HeapProfiler.collectGarbage');programas++;}
      catch {/* Renderer encerrando; os demais continuam. */}
      finally {await cdp.detach().catch(()=>undefined);}
    }
    const after=usoRam();return {antes:before.porcentagem,depois:after.porcentagem,liberado:Math.max(0,before.usada-after.usada),programas};
  })().finally(()=>{running=undefined;});
}
