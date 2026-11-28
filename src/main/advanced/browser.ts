import { EventEmitter } from 'node:events';
import type { BrowserContext, Page as PlaywrightPage, CDPSession } from 'playwright-core';
import {assertContextAvailable,contextUnavailableReason,BrowserUnavailableError,type BrowserUnavailableReason} from '../automation-lifecycle';
export type { Frame } from 'playwright-core';
export type Page = PlaywrightPage & { createCDPSession():Promise<CDPSession> };

/** Adapta o controlador herdado ao contexto real, aberto pelo gerenciador interno. */
export class Browser extends EventEmitter {
  private alive = true;
  private ended:BrowserUnavailableReason|null=null;
  private readonly onPage = (page:PlaywrightPage) => this.emit('targetcreated',{page:async()=>this.wrap(page)});
  private readonly onClose = () => this.unavailable(contextUnavailableReason(this.context)??'context-closed');
  private readonly onDisconnect = () => this.unavailable('connection-lost');
  private unavailable(reason:BrowserUnavailableReason) {
    if (!this.alive) return;
    this.alive=false;this.ended=reason;
    this.context.off('page',this.onPage);
    this.context.off('close',this.onClose);
    this.context.browser()?.off('disconnected',this.onDisconnect);
    this.emit('disconnected',reason);
  }
  constructor(readonly context:BrowserContext,private closeOwned:()=>Promise<void>,readonly locationProblem?:string) {
    super();
    context.on('page',this.onPage);
    context.once('close',this.onClose);
    context.browser()?.once('disconnected',this.onDisconnect);
    try{assertContextAvailable(context);}
    catch(error){this.unavailable(contextUnavailableReason(context)??'context-closed');throw error;}
  }
  get connected() { return this.alive && contextUnavailableReason(this.context)===null; }
  get disconnectReason():BrowserUnavailableReason|null {return this.ended??contextUnavailableReason(this.context);}
  private assertAvailable(){
    if(!this.alive)throw new BrowserUnavailableError(this.ended??'cancelled');
    assertContextAvailable(this.context);
  }
  private wrap(page:PlaywrightPage):Page {
    // A page may be wrapped again after detaching this adapter. Bind CDP helpers
    // to its actual context, never the mutable availability of an old wrapper.
    const context=this.context;
    if (!('createCDPSession' in page)) Object.defineProperty(page,'createCDPSession',{value:async()=>{assertContextAvailable(context);return context.newCDPSession(page);}});
    return page as Page;
  }
  async pages():Promise<Page[]> { this.assertAvailable();return this.context.pages().filter(page=>!page.isClosed()).map(page=>this.wrap(page)); }
  async newPage():Promise<Page> {
    this.assertAvailable();
    try{const page=await this.context.newPage();this.assertAvailable();return this.wrap(page);}
    catch(error){this.assertAvailable();throw error;}
  }
  async close() { await this.closeOwned(); this.unavailable('cancelled'); }
  /** Só remove os listeners deste painel. Nunca encerra outros contextos/processos. */
  disconnect() { this.unavailable('cancelled'); }
}
