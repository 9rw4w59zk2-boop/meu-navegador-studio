import {isIP} from 'node:net';
import type {IpRegionPolicy} from '../shared/identity';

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
  // Keep the IP estimate for inspection. Only a reported uncertainty in metres
  // can accompany a position delivered to a web page.
  const {latitude,longitude,accuracy}=data;
  const validCoordinates=Number.isFinite(latitude)&&Number.isFinite(longitude)&&Math.abs(latitude)<=90&&Math.abs(longitude)<=180;
  if (accuracy != null && (!Number.isFinite(accuracy) || accuracy <= 0 || accuracy > 21_000_000))
    throw Error('Identidade regional: precisão inválida no observador.');
  const estimate=validCoordinates?{latitude,longitude,accuracy:accuracy??null}:undefined;
  const position=policy.location && estimate && typeof accuracy==='number'?{latitude,longitude,accuracy}:undefined;
  if(policy.location&&!estimate)throw Error('Identidade regional: coordenadas ausentes ou inválidas.');
  let locale:string|undefined;
  if(policy.proxyLocale){
    const country=data.country_code;
    if(typeof country!=='string' || !/^[A-Z]{2}$/.test(country))throw Error('País ausente.');
    const defaults:Record<string,string>={US:'en-US',GB:'en-GB',AU:'en-AU',BR:'pt-BR',PT:'pt-PT',FR:'fr-FR',DE:'de-DE',JP:'ja-JP',IT:'it-IT',MX:'es-MX',ES:'es-ES',CO:'es-CO',PE:'es-PE',EC:'es-EC',VE:'es-VE',BO:'es-BO',PY:'es-PY',UY:'es-UY',ME:'sr-ME',CL:'es-CL',AR:'es-AR',CA:'en-CA',ID:'id-ID',EE:'et-EE',CZ:'cs-CZ',SK:'sk-SK',PL:'pl-PL',HU:'hu-HU',RO:'ro-RO',BG:'bg-BG',HR:'hr-HR',SI:'sl-SI',RS:'sr-RS',BA:'bs-BA',MK:'mk-MK',AL:'sq-AL',GR:'el-GR',TR:'tr-TR',UA:'uk-UA',RU:'ru-RU',BY:'be-BY',LT:'lt-LT',LV:'lv-LV',FI:'fi-FI',SE:'sv-SE',NO:'nb-NO',DK:'da-DK',NL:'nl-NL',BE:'nl-BE',CH:'de-CH',AT:'de-AT',IE:'en-IE',IS:'is-IS',IL:'he-IL',AE:'ar-AE',SA:'ar-SA',MA:'ar-MA',EG:'ar-EG',TN:'ar-TN',ZA:'en-ZA',IN:'hi-IN',PK:'ur-PK',BD:'bn-BD',CN:'zh-CN',TW:'zh-TW',HK:'zh-HK',KR:'ko-KR',TH:'th-TH',VN:'vi-VN',MY:'ms-MY',PH:'fil-PH',SG:'en-SG',NZ:'en-NZ',KE:'sw-KE',NG:'en-NG',GH:'en-GH'};
    const primary=preferredLanguage || (country==='US'?'en-US':String(data.languages??'').split(',')[0].trim() || defaults[country]);
    if(!primary)throw Error('Identidade regional: informe o idioma de conteúdo para esse país.');
    const canonical=new Intl.Locale(primary);
    locale=canonical.region?canonical.toString():new Intl.Locale(canonical,{region:country}).toString();
    if(!Intl.DateTimeFormat.supportedLocalesOf(locale).length)throw Error('Idioma regional indisponível.');
  }
  const country=typeof data.country_code==='string' && /^[A-Z]{2}$/.test(data.country_code)?data.country_code:undefined;
  return {ip:data.ip as string,zone,position,estimate,locale,country};
}
