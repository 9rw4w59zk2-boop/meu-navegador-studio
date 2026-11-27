import {randomUUID} from 'node:crypto';
import {isIP} from 'node:net';
import {endpointOf} from './proxy-endpoint';
import type {Credentials} from './proxy-credentials';
import type {ParsedProxy,ProxyEndpoint} from '../shared/proxy';

const invalid=()=>Error('Formato inválido. Confira o endereço e a porta do proxy.');
const address=/^(\[[^\]]+\]|[a-z0-9.-]+)\s*:\s*(\d+)$/i;
function endpoint(text:string,scheme:string|null){
  const pair=address.exec(text.trim());
  if(!pair)return;
  try{return endpointOf({host:pair[1],port:Number(pair[2]),scheme:scheme??'http'});}catch{return;}
}
function login(text:string,encoded:boolean){
  const i=text.indexOf(':');
  if(i<1 || i===text.length-1)return;
  const decode=(v:string)=>encoded?decodeURIComponent(v):v;
  const username=decode(text.slice(0,i)),password=decode(text.slice(i+1));
  if(username.length>512 || password.length>2048 || /[\x00-\x1f\x7f]/.test(username+password))return;
  return {username,password};
}

export function parseProxyLine(input:string){
  if(input.length>8192 || /[\x00\r\n]/.test(input))throw invalid();
  const text=input.trimStart();
  const prefix=/^([a-z][a-z0-9+.-]*):\/\//i.exec(text);
  const protocol=prefix?.[1].toLowerCase()??null;
  const scheme=protocol==='socks5h'?'socks5':protocol;
  const candidates:{endpoint:ProxyEndpoint;credentials?:Credentials}[]=[];
  function add(host:string,auth?:string){
    const parsed=endpoint(host,scheme);
    if(!parsed)return;
    if(auth===undefined){candidates.push({endpoint:parsed});return;}
    try{
      const credentials=login(auth,!!prefix);
      if(credentials)candidates.push({endpoint:parsed,credentials});
    }catch{/* Invalid URL escape. Never include credentials in an error. */}
  }
  if(prefix){
    const body=text.slice(prefix[0].length).trimEnd().replace(/\/$/,'');
    if(/[/?#\\]/.test(body))throw invalid();
    const at=body.lastIndexOf('@');
    add(body.slice(at+1),at<0?undefined:body.slice(0,at));
  }else{
    if(isIP(text.trim())===6)throw invalid();
    add(text);
    const left=/^(\[[^\]]+\]\s*:\s*\d+|[a-z0-9.-]+\s*:\s*\d+)\s*([:@])(.+)$/i.exec(text);
    if(left)add(left[1],left[3]);
    // An endpoint is structural only if the entire suffix is a valid host and port.
    const right=/^(.+)([@:])(\[[^\]]+\]\s*:\s*\d+|[a-z0-9.-]+\s*:\s*\d+)\s*$/i.exec(text);
    if(right)add(right[3],right[1]);
  }
  if(candidates.length!==1)throw invalid();
  const {endpoint:route,credentials}=candidates[0];
  return {summary:{host:route.host,port:route.port,scheme:scheme?route.scheme:null,username:credentials?.username??null},credentials};
}

export class ProxyPaste {
  private entries=new Map<string,{summary:ParsedProxy;credentials:Credentials}>();
  stage(input:unknown):ParsedProxy[]{
    if(typeof input!=='string'||input.length>1024*1024)throw invalid();
    const lines=input.split(/\r\n?|\n/).filter(line=>line.trim());
    if(!lines.length)throw invalid();
    // Validate the whole batch before retaining any credentials.
    return lines.map(parseProxyLine).map(({summary,credentials})=>{
      const result={...summary,ticket:credentials?randomUUID():null};
      if(credentials && result.ticket)this.entries.set(result.ticket,{summary:result,credentials});
      return result;
    });
  }
  discard(ticket:unknown){if(typeof ticket==='string')this.entries.delete(ticket);}
  clear(){this.entries.clear();}
  credentials(ticket:unknown,endpoint:ProxyEndpoint):Credentials{
    const entry=typeof ticket==='string'?this.entries.get(ticket):undefined;
    if(!entry || endpoint.host!==entry.summary.host || endpoint.port!==entry.summary.port ||
      (entry.summary.scheme && endpoint.scheme!==entry.summary.scheme))
      throw Error('Cole novamente o proxy para confirmar as credenciais.');
    return entry.credentials;
  }
}