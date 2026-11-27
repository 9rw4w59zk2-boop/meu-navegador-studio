import type {BrowserContext,Page} from 'playwright-core';
import {mediaKinds,type MediaPolicy} from '../shared/media';

export async function applyMedia(context:BrowserContext,policy:MediaPolicy) {
  const blocked=mediaKinds.filter(key=>policy[key]==='block');
  if (!blocked.length) return;
  const browser=context.browser();

  // The default context of this external browser process belongs to exactly one UUID.
  // Keep the browser-level session attached across tabs. Detaching releases overrides.
  try {
    if (!browser) throw Error('Processo indisponível.');
    const controller=await browser.newBrowserCDPSession();
    for(const name of blocked) await controller.send('Browser.setPermission',{permission:{name},setting:'denied'});
  } catch(cause) {
    throw Object.assign(new Error('Mídia: não foi possível aplicar o bloqueio solicitado.',{cause}),{code:'STUDIO_PERMISSION_REQUIRED'});
  }
}

export async function resetMediaSites(page:Page) {
  await page.goto('chrome://settings/content');
  if(page.url()!=='chrome://settings/content')throw Error('Mídia: configurações nativas indisponíveis.');
  await page.evaluate(async()=>{
    const moduleURL='chrome://resources/js/cr.js';
    const {sendWithPromise}=await import(moduleURL);
    type Site={origin:string;embeddingOrigin:string;source:string;incognito:boolean;isEmbargoed:boolean};
    const chrome=(window as unknown as {chrome:{send(name:string,args:unknown[]):void}}).chrome;
    const mutable=(s:Site)=>!s.incognito && (s.source==='preference'||s.source==='embargo'||s.isEmbargoed);
    for(const category of ['media-stream-camera','media-stream-mic']) {
      const listed=async()=>((await sendWithPromise('getExceptionList',category)) as Site[]).filter(mutable);
      for(const site of await listed()) chrome.send('resetCategoryPermissionForPattern',[site.origin,site.embeddingOrigin,category,false]);
      if ((await listed()).length)throw Error('Mídia: parte das decisões continua salva. Repita a restauração.');
    }
  });
}
