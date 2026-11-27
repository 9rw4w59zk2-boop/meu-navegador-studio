import {isIP} from 'node:net';
import {parseIpRegion} from './ip-region';
export function proxyRegionSummary(value:unknown){
  if(!value||typeof value!=='object')throw Error('IP de saída não confirmado.');
  const row=value as Record<string,unknown>;
  if(row.success===false||typeof row.ip!=='string'||!isIP(row.ip))throw Error('IP de saída não confirmado.');
  const country=typeof row.country_code==='string'?row.country_code:row.country;
  const data=JSON.stringify({...row,country_code:country});
  const policy={endpoint:'https://ipwho.is/',zone:false,location:false};
  let fuso:string|undefined,idioma:string|undefined;
  try{fuso=parseIpRegion(data,{...policy,zone:true}).zone;}catch{/* Some observers return only the exit IP. */}
  try{idioma=parseIpRegion(data,{...policy,proxyLocale:true}).locale;}catch{/* Manual selection stays available. */}
  return {ip:row.ip,pais:typeof row.country==='string'?row.country:undefined,
    cidade:typeof row.city==='string'?row.city:undefined,fuso,idioma};
}
