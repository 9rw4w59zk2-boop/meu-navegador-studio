import type {CookieFormat} from '../shared/profiles';

type Portable=Exclude<CookieFormat,'protected'>;
type Row=Record<string,unknown>;
const invalid=()=>new Error('Arquivo de cookies inválido ou incompatível.');
const metadata='# Meu-Navegador ';
const allowedExtras=['sameSite','priority','sourceScheme','sourcePort','expires'] as const;
function object(value:unknown):value is Row{return !!value && typeof value==='object' && !Array.isArray(value);}

// Accept the portable WebExtensions JSON layout while retaining the archive's
// normal eligibility, domain and partition checks in cookie-archive.
function portableJsonRow(input:Row):Row {
  if(!('expirationDate' in input || 'hostOnly' in input || 'session' in input || 'storeId' in input))return input;
  const {expirationDate,hostOnly,session,storeId,id,...row}=input;
  if(typeof row.domain!=='string' || (hostOnly!==undefined &&
     (typeof hostOnly!=='boolean' || (hostOnly && row.domain.startsWith('.')))))throw invalid();
  if(session!==undefined && typeof session!=='boolean')throw invalid();
  if(id!==undefined && (typeof id!=='number'||!Number.isSafeInteger(id)))throw invalid();
  if(storeId!==undefined && storeId!==null && storeId!=='0')throw invalid();
  if(expirationDate!==undefined && (typeof expirationDate!=='number'||!Number.isFinite(expirationDate)||
     (row.expires!==undefined && row.expires!==expirationDate)))throw invalid();
  if(session===true && (expirationDate!==undefined || (row.expires!==undefined && row.expires!==-1)))throw invalid();
  if(session===false && !(typeof (expirationDate??row.expires)==='number' && Number(expirationDate??row.expires)>0))throw invalid();
  if(session===true)row.expires=-1;
  else if(expirationDate!==undefined)row.expires=expirationDate;
  if(hostOnly===false && !row.domain.startsWith('.'))row.domain='.'+row.domain;
  if(row.sameSite==='unspecified')delete row.sameSite;
  else if(row.sameSite==='no_restriction')row.sameSite='None';
  else if(row.sameSite==='strict')row.sameSite='Strict';
  else if(row.sameSite==='lax')row.sameSite='Lax';
  return row;
}

export function encodeCookies(cookies:Row[],format:Portable){
  let text:string,skipped=0;
  if(format.endsWith('json'))text=JSON.stringify(cookies);
  else{
    const lines=['# Netscape HTTP Cookie File'];
    for(const c of cookies){
      const columns=[c.domain,String(c.domain).startsWith('.')?'TRUE':'FALSE',c.path,'TRUE',String(Math.floor(Number(c.expires))),c.name,c.value];
      if(c.partitionKey || columns.some(x=>typeof x!=='string'||/[\t\r\n\0]/.test(x))){skipped++;continue;}
      lines.push(metadata+JSON.stringify(Object.fromEntries(allowedExtras.filter(k=>c[k]!==undefined).map(k=>[k,c[k]]))),columns.join('\t'));
    }
    text=lines.join('\n')+'\n';
  }
  const raw=Buffer.from(text,'utf8');
  return {data:format.startsWith('base64')?Buffer.from(raw.toString('base64'),'ascii'):raw,skipped};
}
export function decodeCookies(raw:Buffer,format:Portable):Row[]{
  try {
    let bytes=raw;
    if(format.startsWith('base64')){
      const encoded=raw.toString('utf8').trim();
      bytes=Buffer.from(encoded,'base64');
      if(!encoded || bytes.toString('base64')!==encoded)throw invalid();
    }
    const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    if(format.endsWith('json')){
      const rows:unknown=JSON.parse(text);
      if(!Array.isArray(rows)||!rows.every(object))throw invalid();
      return rows.map(portableJsonRow);
    }
    const rows:Row[]=[];
    let extras:Row={};
    for(const line of text.split(/\r?\n/)){
      if(line.startsWith(metadata)){
        const fields:unknown=JSON.parse(line.slice(metadata.length));
        if(!object(fields)||Object.keys(fields).some(k=>!allowedExtras.includes(k as typeof allowedExtras[number])))throw invalid();
        extras=fields;continue;
      }
      if(!line || (line.startsWith('#')&&!line.startsWith('#HttpOnly_')))continue;
      const fields=line.split('\t');
      if(fields.length!==7)throw invalid();
      const [rawDomain,subdomains,path,secure,until,name,value]=fields;
      const httpOnly=rawDomain.startsWith('#HttpOnly_'), domain=httpOnly?rawDomain.slice(10):rawDomain;
      if(!['TRUE','FALSE'].includes(subdomains)||!['TRUE','FALSE'].includes(secure)||!/^\d+$/.test(until))throw invalid();
      if(extras.expires!==undefined && (typeof extras.expires!=='number'||Math.floor(extras.expires)!==Number(until)))throw invalid();
      if(domain.startsWith('.') && subdomains==='FALSE')throw invalid();
      rows.push({...extras,domain:subdomains==='TRUE'&&!domain.startsWith('.')?'.'+domain:domain,path,name,value,
        httpOnly,secure:secure==='TRUE',expires:extras.expires??Number(until)});
      extras={};
    }
    return rows;
  }catch{throw invalid();}
}
