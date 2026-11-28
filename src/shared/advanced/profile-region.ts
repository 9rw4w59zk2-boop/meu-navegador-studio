import {validateIdentity,type IdentitySettings} from '../identity';
import type {OpcoesCriacaoMassa} from './types';

export function regionalIdentity(base:IdentitySettings,region:OpcoesCriacaoMassa['region'],proxied:boolean):IdentitySettings{
  if(region===undefined)return validateIdentity(base);
  if(!region||!['manual','proxy'].includes(region.mode)||typeof region.language!=='string'||typeof region.zone!=='string')
    throw Error('Configuração regional inválida.');
  const language=region.language.trim(),zone=region.zone.trim();
  if(language&&!Intl.DateTimeFormat.supportedLocalesOf(language).length)throw Error('O idioma informado está indisponível.');
  if(region.mode==='proxy'&&!proxied)throw Error('A região automática exige um proxy configurado.');
  if(region.mode==='manual'&&!language&&!zone)throw Error('Informe o idioma ou o fuso horário.');
  if(region.mode==='proxy'&&zone)throw Error('O fuso automático usa a saída do proxy.');
  const previous = base.mode==='manual' ? base.ipRegion : undefined;
  const ipRegion = region.mode==='proxy'
    ? {endpoint:previous?.endpoint??'https://ipwho.is/',requireProxy:true,zone:true,location:previous?.location??false,proxyLocale:true}
    : previous?.location ? {endpoint:previous.endpoint,zone:false,location:true,requireProxy:previous.requireProxy} : undefined;
  return validateIdentity({...base,mode:'manual',ipRegion,
    webRTC:base.mode==='manual'?base.webRTC:proxied?'proxyOnly':'inherit',
    languages:language?[language]:[],referenceTimeZone:zone||null});
}
