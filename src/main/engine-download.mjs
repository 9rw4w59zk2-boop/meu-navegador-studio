// Downloads an explicitly chosen HTTPS package, checks its independently obtained SHA-256,
// and saves it to a new file. Only catalog downloads can use the GitHub asset redirect.
import {createHash, randomUUID} from 'node:crypto';
import {open, link, unlink, lstat, realpath} from 'node:fs/promises';
import {resolve, dirname, basename, join} from 'node:path';
import {lookup} from 'node:dns/promises';
import {request as httpsRequest} from 'node:https';
import {BlockList,isIP} from 'node:net';
export const maxBytes = 4 * 1024 ** 3;
export function validateSource(raw, expected){
  if(typeof raw!=='string'||raw.length>2048)throw Error('URL inválida.');
  const url=new URL(raw);
  if(url.protocol!=='https:'||url.username||url.password||url.hash||url.search||url.port||!url.hostname.includes('.')||isIP(url.hostname)||/\.(?:local|localhost|internal|test|invalid|onion|home\.arpa)\.?$/i.test(url.hostname)||url.hostname.endsWith('.'))throw Error('Informe uma URL HTTPS pública, sem credenciais, parâmetros ou porta personalizada.');
  if(typeof expected!=='string'||!/^[a-fA-F0-9]{64}$/.test(expected))throw Error('Informe o SHA-256 de 64 caracteres obtido de fonte confiável.');
  return {url,expected:expected.toLowerCase()};
}
export function isPublicIPv4(address){
  if(isIP(address)!==4)return false;
  const [a,b,c]=address.split('.').map(Number);
  return !(a===0||a===10||a===127||a>=224||(a===100&&b>=64&&b<=127)||
    (a===169&&b===254)||(a===172&&b>=16&&b<=31)||
    (a===192&&(b===0||b===168||(b===88&&c===99)))||
    (a===198&&(b===18||b===19||(b===51&&c===100)))||
    (a===203&&b===0&&c===113));
}
export async function resolvePublicIPv4(host,resolveHost=lookup){
  const answers=await resolveHost(host,{family:4,all:true});
  if(!answers.length||answers.some(a=>!isPublicIPv4(a.address)))throw Error('A fonte não possui uma resolução IPv4 pública permitida.');
  return answers[0].address;
}
const globalV6=new BlockList(),specialV6=new BlockList();
globalV6.addSubnet('2000::',3,'ipv6');
for(const [prefix,bits] of [['2001::',23],['2001:db8::',32],['2002::',16],['3fff::',20]]){
  specialV6.addSubnet(prefix,bits,'ipv6');
}
export function isPublicIPv6(address){
  return isIP(address)===6&&!address.includes('%')&&globalV6.check(address,'ipv6')&&!specialV6.check(address,'ipv6');
}
export async function publicAddresses(host,resolveHost=lookup){
  const answers=await resolveHost(host,{all:true,verbatim:true});
  if(!answers.length||answers.some(({address,family})=>!(family===4&&isPublicIPv4(address)||family===6&&isPublicIPv6(address))))
    throw Error('A fonte deve resolver exclusivamente para endereços IP públicos.');
  return answers;
}
async function requestPublic(url,{signal,offset=0}){
  signal.throwIfAborted();
  const addresses=await publicAddresses(url.hostname);
  signal.throwIfAborted();
  // Pin the validated address; preserve DNS name for TLS verification and Host.
  return new Promise((resolve,reject)=>{
    const req=httpsRequest(url,{signal,agent:false,autoSelectFamily:true,
      rejectUnauthorized:true,lookup:(_host,opts,callback)=>opts.all?callback(null,addresses):callback(null,addresses[0].address,addresses[0].family),
      headers:{'accept-encoding':'identity',...(offset?{range:'bytes='+offset+'-'}:{})}},res=>{
      const headers={get:name=>{const value=res.headers[name.toLowerCase()];return typeof value==='string'?value:null;}};
      resolve({status:res.statusCode,headers,body:res,close:()=>res.destroy()});
    });
    req.on('error',reject);req.end();
  });
}
const studioEngineReleasePath = /^\/9rw4w59zk2-boop\/meu-navegador-studio\/releases\/download\/motores-chromium\/privacy(?:159|160)-[\d.]+-[a-f0-9]{16}\.zip$/;

async function requestCatalogPackage(url, request, options) {
  const response = await request(url, options);
  if (response.status !== 302 || url.hostname !== 'github.com' || !studioEngineReleasePath.test(url.pathname)) {
    return response;
  }

  const location = response.headers.get('location');
  response.close?.();
  if (!location) throw Error('O GitHub não informou o endereço do pacote.');
  const asset = new URL(location);
  if (asset.origin !== 'https://release-assets.githubusercontent.com' || asset.username || asset.password ||
      asset.hash || !asset.pathname.startsWith('/github-production-release-asset/')) {
    throw Error('O GitHub redirecionou para um endereço de pacote inesperado.');
  }

  // The asset URL is signed. Revalidate DNS and TLS at the CDN and preserve the requested range.
  return request(asset, options);
}
// Private, content-addressed transfer cache. The embedded catalog supplies both
// the final digest and exact length. A mirror can never authorize different bytes.
export async function resumePackage(raw,expected,output,{request=requestPublic,size,signal:external,onProgress}){
  const validated=validateSource(raw,expected);
  if(!Number.isSafeInteger(size)||size<=0||size>maxBytes)throw Error('Tamanho inválido no catálogo.');
  const signal=AbortSignal.any([AbortSignal.timeout(30*60*1000),...(external?[external]:[])]);
  signal.throwIfAborted();
  let fd;
  try {fd=await open(output,'wx+',0o600);}
  catch(error){
    if(error.code!=='EEXIST')throw error;
    const meta=await lstat(output);
    if(!meta.isFile()||meta.nlink!==1||await realpath(output)!==join(await realpath(dirname(output)),basename(output)))throw Error('Cache redirecionado.');
    fd=await open(output,'r+');
    const actual=await fd.stat();
    if(actual.dev!==meta.dev||actual.ino!==meta.ino||actual.nlink!==1){await fd.close();throw Error('Cache alterado.');}
  }
  let response;
  try{
    let bytes=(await fd.stat()).size;
    if(bytes>size){await fd.truncate(0);bytes=0;}
    const start=bytes;
    onProgress?.(bytes,size);
    if(bytes<size){
      response=await requestCatalogPackage(validated.url,request,{redirect:'error',credentials:'omit',signal,offset:bytes});
      if(response.headers.get('content-encoding') && response.headers.get('content-encoding')!=='identity')throw Error('Codificação de pacote inesperada.');
      if(response.status===206 && bytes>0){
        if(response.headers.get('content-range')!=='bytes '+bytes+'-'+(size-1)+'/'+size)
          throw Error('O servidor confirmou um intervalo incorreto.');
      }else if(response.status===200){
        // Hosts without Range serve a complete file from the beginning.
        bytes=0;
      }else throw Error('O servidor não disponibilizou o pacote solicitado.');
      const length=response.headers.get('content-length');
      if(!response.body || (length!==null && (!/^\d+$/.test(length)||Number(length)!==size-bytes)))
        throw Error('Tamanho HTTP diferente do catálogo.');
      if(!bytes && start){await fd.truncate(0);onProgress?.(0,size);}
      for await(const chunk of response.body){
        signal.throwIfAborted();
        if(bytes+chunk.byteLength>size){await fd.truncate(0);throw Error('O pacote excede o tamanho autorizado.');}
        let consumed=0;
        while(consumed<chunk.byteLength){
          const {bytesWritten}=await fd.write(chunk,consumed,chunk.byteLength-consumed,bytes);
          if(!bytesWritten)throw Error('Falha de gravação.');
          consumed+=bytesWritten;bytes+=bytesWritten;
        }
        onProgress?.(bytes,size);
      }
      if(bytes!==size)throw Error('Transferência interrompida. Retome o download.');
      await fd.sync();
    }
    signal.throwIfAborted();
    const hash=createHash('sha256');
    for await(const chunk of fd.createReadStream({start:0,autoClose:false})){signal.throwIfAborted();hash.update(chunk);}
    if(hash.digest('hex')!==validated.expected){await fd.truncate(0);throw Error('SHA-256 divergente. O pacote foi recusado.');}
    return {bytes,sha256:validated.expected};
  }finally{response?.close?.();await fd.close();}
}

export async function preparePackage(raw,expected,output,{request=requestPublic,limit=maxBytes,signal:externalSignal,onProgress}={}){
  const validated=validateSource(raw,expected);
  const destination=resolve(output);
  const temporary=join(dirname(destination),`.${basename(destination)}.${randomUUID()}.partial`);
  let fd; let owned=false; let response;
  const deadline=AbortSignal.timeout(10*60*1000);
  const signal=externalSignal?AbortSignal.any([externalSignal,deadline]):deadline;
  try{
    signal.throwIfAborted();
    response=await request(validated.url,{redirect:'error',credentials:'omit',signal});
    if(response.status!==200||!response.body)throw Error('Resposta de download inválida.');
    const length=response.headers.get('content-length');
    if(length!==null&&(!/^\d+$/.test(length)||Number(length)>limit))throw Error('Pacote excede o limite.');
    fd=await open(temporary,'wx',0o600);owned=true;
    const total=length===null?null:Number(length);
    onProgress?.(0,total);
    const hash=createHash('sha256');let bytes=0;
    for await(const chunk of response.body){
      signal.throwIfAborted();
      bytes+=chunk.byteLength;
      if(bytes>limit)throw Error('Pacote excede o limite.');
      hash.update(chunk);
      let offset=0;
      while(offset<chunk.byteLength){const {bytesWritten}=await fd.write(chunk,offset,chunk.byteLength-offset);if(!bytesWritten)throw Error('Falha de gravação.');offset+=bytesWritten;}
      onProgress?.(bytes,total);
    }
    if(total!==null && bytes!==total)throw Error('Tamanho do download divergente.');
    if(!bytes||hash.digest('hex')!==validated.expected)throw Error('SHA-256 divergente ou pacote vazio.');
    await fd.sync();await fd.close();fd=undefined;
    // Atomic no-overwrite publication. Requires a filesystem supporting hard links (e.g. NTFS).
    signal.throwIfAborted();
    await link(temporary,destination);
    return {bytes,sha256:validated.expected};
  }finally{
    response?.close?.();
    if(fd)await fd.close().catch(()=>{});
    if(owned)await unlink(temporary).catch(()=>{});
  }
}
