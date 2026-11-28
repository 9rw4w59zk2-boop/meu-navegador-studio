import {isIP} from 'node:net';
import type {BrowserContext,Page} from 'playwright-core';
import type {IpRegionPolicy,LocationPolicy} from '../shared/identity';

export function regionalHttpError(status:number){
  return Error(status===429
    ? 'Identidade regional: o observador atingiu o limite de consultas (HTTP 429). Tente novamente mais tarde.'
    : 'Identidade regional: o observador respondeu HTTP '+status+' pela rota do perfil.');
}

export async function readIpRegion(page:Page,policy:IpRegionPolicy,preferredLanguage?:string) {
  const url=new URL(policy.endpoint);
  await page.route('**/*',route=>{
    const req=route.request();
    return req.isNavigationRequest() && req.frame()===page.mainFrame() && !req.redirectedFrom() &&
      req.url()===url.href ? route.continue() : route.abort();
  });
  const session=await page.context().newCDPSession(page);
  await session.send('Emulation.setScriptExecutionDisabled',{value:true});
  const response=await page.goto(url.href,{timeout:10000,waitUntil:'load'});
  if(response && !response.ok())throw regionalHttpError(response.status());
  if(!response || response.url()!==url.href ||
     !/^application\/json\b/i.test(response.headers()['content-type']??''))
    throw Error('O observador precisa responder JSON por HTTPS.');
  return parseIpRegion(await response.text(),policy,preferredLanguage);
}

export function parseIpRegion(raw:string,policy:IpRegionPolicy,preferredLanguage?:string){
  if(raw.length>8192)throw Error('Resposta regional excessiva.');
  const data=JSON.parse(raw);
  if(!data || data.success===false || typeof data.ip!=='string' || !isIP(data.ip))throw Error('Resposta sem endereço IP.');
  let zone:string|undefined;
  if(policy.zone && !policy.nativeZone){
    const name=typeof data.timezone==='object'?data.timezone?.id:data.timezone;
    if(typeof name!=='string' || !name || name.length>80 || /^[+-]/.test(name))throw Error('Fuso ausente.');
    zone=new Intl.DateTimeFormat('en',{timeZone:name}).resolvedOptions().timeZone;
  }
  const {latitude,longitude,accuracy}=data;
  const validCoordinates=Number.isFinite(latitude)&&Number.isFinite(longitude)&&Math.abs(latitude)<=90&&Math.abs(longitude)<=180;
  const radius=Number.isFinite(accuracy)&&accuracy>0?accuracy:undefined;
  const estimate=validCoordinates?{latitude,longitude,accuracy:radius??null}:undefined;
  const position=policy.location&&validCoordinates&&radius?{latitude,longitude,accuracy:radius}:undefined;
  // A coordinate pair by itself carries no information about its error radius.
  const locationProblem=policy.location&&!position
    ? validCoordinates
      ? 'Localização por IP indisponível: o observador não informou um raio de precisão válido.'
      : 'Localização por IP indisponível: o observador não informou coordenadas válidas.'
    : undefined;
  let locale:string|undefined;
  if(policy.proxyLocale){
    const country=data.country_code;
    if(typeof country!=='string' || !/^[A-Z]{2}$/.test(country))throw Error('País ausente.');
    const defaults:Record<string,string>={US:'en-US',GB:'en-GB',AU:'en-AU',BR:'pt-BR',PT:'pt-PT',FR:'fr-FR',DE:'de-DE',JP:'ja-JP',IT:'it-IT',MX:'es-MX',ES:'es-ES',ME:'sr-ME',CL:'es-CL',AR:'es-AR'};
    const primary=preferredLanguage || (country==='US'?'en-US':String(data.languages??'').split(',')[0].trim() || defaults[country]);
    if(!primary)throw Error('Identidade regional: informe o idioma de conteúdo para esse país.');
    const canonical=new Intl.Locale(primary);
    locale=canonical.region?canonical.toString():new Intl.Locale(canonical,{region:country}).toString();
    if(!Intl.DateTimeFormat.supportedLocalesOf(locale).length)throw Error('Idioma regional indisponível.');
  }
  const country=typeof data.country_code==='string' && /^[A-Z]{2}$/.test(data.country_code)?data.country_code:undefined;
  return {ip:data.ip as string,zone,position,estimate,locationProblem,locale,country};
}

// The context-wide denial prevents device location even in new tabs and popups.
export async function applyIpLocation(context:BrowserContext,region:ReturnType<typeof parseIpRegion>|undefined,
  permission?:LocationPolicy,origins?:string[]){
  const effectivePermission=region?.locationProblem?'block':permission;
  if(effectivePermission==='allow'||effectivePermission==='block'){
    const controller=await context.browser()!.newBrowserCDPSession();
    // Chromium clears these overrides when the owning CDP session detaches.
    for(const origin of (effectivePermission==='allow'?origins:undefined)??[undefined])
      await controller.send('Browser.setPermission',{permission:{name:'geolocation'},origin,
        setting:effectivePermission==='allow'?'granted':'denied'});
  }
  if(region?.position && effectivePermission!=='block')await context.setGeolocation(region.position);
}
