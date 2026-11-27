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
  return validateIdentity({...base,mode:'manual',webRTC:base.mode==='manual'?base.webRTC:proxied?'proxyOnly':'inherit',
    languages:language?[language]:[],referenceTimeZone:zone||null,
    ...(region.mode==='proxy'?{ipRegion:{endpoint:'https://ipwho.is/',requireProxy:true,zone:true,location:false,proxyLocale:true}}:{})});
}
