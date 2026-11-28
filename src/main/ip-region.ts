import {isIP} from 'node:net';
import type {IpRegionPolicy} from '../shared/identity';

/**
 * A region provider may return Studio/ipwho.is JSON (accuracy in metres),
 * or a normalized GeoIP2 City JSON response (location.accuracy_radius in km).
 * IP is mandatory: never silently assign one proxy's position to another.
 */
export function parseIpRegion(raw:string,policy:IpRegionPolicy,preferredLanguage?:string){
  if(raw.length>8192)throw Error('Resposta regional excessiva.');
  const data:unknown=JSON.parse(raw);
  if(!data || typeof data!=='object' || Array.isArray(data))throw Error('Resposta regional inválida.');
  const d=data as Record<string,unknown>;
  if(d.success===false)throw Error('Identidade regional: serviço recusou a consulta.');
  const traits=d.traits && typeof d.traits==='object' && !Array.isArray(d.traits)
    ? d.traits as Record<string,unknown> : {};
  const mainIp=d.ip,traitsIp=traits.ip_address;
  if(mainIp!==undefined && traitsIp!==undefined && mainIp!==traitsIp)
    throw Error('Identidade regional: IP inconsistente na resposta.');
  const ip=mainIp??traitsIp;
  if(typeof ip!=='string' || !isIP(ip))throw Error('Resposta sem endereço IP.');

  const location=d.location && typeof d.location==='object' && !Array.isArray(d.location)
    ? d.location as Record<string,unknown> : {};
  const latitude=d.latitude??location.latitude, longitude=d.longitude??location.longitude;
  const validCoordinates=typeof latitude==='number' && typeof longitude==='number' &&
    Number.isFinite(latitude) && Number.isFinite(longitude) &&
    Math.abs(latitude)<=90 && Math.abs(longitude)<=180;

  // Do not mistake provider-specific quality scores for a distance.
  // Studio observers expose accuracy in metres; GeoIP2 exposes accuracy_radius
  // in kilometres, explicitly documented by the data vendor.
  let accuracy: number|null = null;
  if(d.accuracy!==undefined && d.accuracy!==null){
    if(typeof d.accuracy!=='number')throw Error('Identidade regional: precisão inválida no observador.');
    accuracy=d.accuracy;
  }else if(location.accuracy_radius!==undefined && location.accuracy_radius!==null){
    if(typeof location.accuracy_radius!=='number')
      throw Error('Identidade regional: raio GeoIP2 inválido.');
    accuracy=location.accuracy_radius*1000;
  }
  if(accuracy!==null && (!Number.isFinite(accuracy)||accuracy<=0||accuracy>21_000_000))
    throw Error('Identidade regional: precisão inválida no observador.');
  const estimate=validCoordinates ? {latitude:latitude as number,longitude:longitude as number,accuracy} : undefined;
  const position=policy.location && estimate && accuracy!==null
    ? {latitude:estimate.latitude,longitude:estimate.longitude,accuracy} : undefined;
  if(policy.location&&!estimate)throw Error('Identidade regional: coordenadas ausentes ou inválidas.');

  let zone:string|undefined;
  if(policy.zone && !policy.nativeZone){
    const rawZone=typeof d.timezone==='object' && d.timezone!==null
      ? (d.timezone as Record<string,unknown>).id : d.timezone;
    const name=rawZone??location.time_zone;
    if(typeof name!=='string'||!name||name.length>80||/^[+-]/.test(name))
      throw Error('Fuso ausente.');
    try{zone=new Intl.DateTimeFormat('en',{timeZone:name}).resolvedOptions().timeZone;}
    catch{throw Error('Identidade regional: fuso inválido.');}
  }

  const countryBlock=d.country && typeof d.country==='object' && !Array.isArray(d.country)
    ? d.country as Record<string,unknown>:undefined;
  const countryCandidate=d.country_code??countryBlock?.iso_code??(typeof d.country==='string'&&d.country.length===2?d.country:undefined);
  const country=typeof countryCandidate==='string' && /^[A-Z]{2}$/.test(countryCandidate)
    ? countryCandidate : undefined;
  let locale:string|undefined;
  if(policy.proxyLocale){
    if(!country)throw Error('País ausente.');
    const defaults:Record<string,string>={US:'en-US',GB:'en-GB',AU:'en-AU',BR:'pt-BR',PT:'pt-PT',FR:'fr-FR',DE:'de-DE',JP:'ja-JP',IT:'it-IT',MX:'es-MX',ES:'es-ES',ME:'sr-ME',CL:'es-CL',AR:'es-AR'};
    const primary=preferredLanguage || (country==='US'?'en-US':String(d.languages??'').split(',')[0].trim() || defaults[country]);
    if(!primary)throw Error('Identidade regional: informe o idioma de conteúdo para esse país.');
    let canonical:Intl.Locale;
    try {canonical=new Intl.Locale(primary);}
    catch {throw Error('Identidade regional: idioma retornado inválido.');}
    locale=canonical.region?canonical.toString():new Intl.Locale(canonical,{region:country}).toString();
    if(!Intl.DateTimeFormat.supportedLocalesOf(locale).length)throw Error('Idioma regional indisponível.');
  }
  return {ip,zone,position,estimate,locale,country};
}
