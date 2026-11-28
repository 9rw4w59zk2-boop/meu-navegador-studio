import {createHash,randomUUID} from 'node:crypto';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {assessPool,decodeEntry,type EngineReading,type PoolResult} from '../shared/fingerprint-pool';

export const poolDigest='05b3937fc090e9f774aafdbc68c25865305cc9db4f135102d677b9505badd06b';
export interface CatalogExpectation {sha256:string;count:number;extended?:boolean}
export async function importPool(file:string,expected:CatalogExpectation={sha256:poolDigest,count:2000}):Promise<unknown[]> {
  if(!/^[a-f0-9]{64}$/.test(expected.sha256) || !Number.isSafeInteger(expected.count) ||
     expected.count<1 || expected.count>20000)throw Error('Manifesto de fingerprints inválido.');
  const bytes=await readFile(file);
  if(createHash('sha256').update(bytes).digest('hex')!==expected.sha256)throw Error('O hash SHA-256 do catálogo diverge do manifesto verificado.');
  const doc=JSON.parse(bytes.toString('utf8'));
  if(!Array.isArray(doc.fingerprints)||doc.fingerprints.length!==expected.count)throw Error('Catálogo incompleto ou com contagem divergente.');
  return doc.fingerprints;
}

// The page sees only names of capabilities. Its response also contains the HTTP
// fields that the engine itself sent after negotiating Accept-CH on loopback.
export async function measurePool(file:string,binary:string,version:string,detailed=false,allowNativeLimits=false,expected?:CatalogExpectation):Promise<PoolResult>{
  const rows=await importPool(file,expected),glKeys=new Set<string>(),gpuKeys=new Set<string>();
  for(const row of rows){try{const e=decodeEntry(row,'');Object.keys(e.gl).forEach(k=>glKeys.add(k));Object.keys(e.gpu.limits).forEach(k=>gpuKeys.add(k));}catch{/* Invalid rows are counted in the final report. */}}
  const path='/'+randomUUID();
  const server=http.createServer((req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Accept-CH','Sec-CH-UA-Full-Version-List, Sec-CH-UA-Arch, Sec-CH-UA-Platform');
    if(req.method!=='GET'||(req.url!==path&&req.url!==path+'/headers')){res.writeHead(404).end();return;}
    if(req.url===path){res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Studio · Compatibilidade local</title>');return;}
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({ua:req.headers['user-agent'],versions:req.headers['sec-ch-ua-full-version-list'],platform:req.headers['sec-ch-ua-platform']}));
  });
  await new Promise<void>((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
  let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined;
  try{
    const addr=server.address();if(!addr||typeof addr==='string')throw Error('Página local indisponível.');
    browser=await chromium.launch({executablePath:binary,chromiumSandbox:true,headless:false,timeout:20000,
      args:['--disable-background-networking','--disable-component-update','--proxy-server=http://127.0.0.1:9','--proxy-bypass-list=127.0.0.1']});
    if(browser.version()!==version)throw Error('A versão executada diverge do motor selecionado.');
    const page=await browser.newPage({viewport:null});
    await page.goto('http://127.0.0.1:'+addr.port+path,{timeout:12000});
    const readingPromise=page.evaluate(async({glKeys,gpuKeys,version})=>{
      const nav=navigator as Navigator & {deviceMemory:number;userAgentData?:{getHighEntropyValues(keys:string[]):Promise<{architecture:string;platform:string;fullVersionList:{brand:string;version:string}[]}>}};
      const [h,ch]=await Promise.all([fetch(location.pathname+'/headers').then(r=>r.json()),nav.userAgentData?.getHighEntropyValues(['architecture','fullVersionList'])]);
      const gl=document.createElement('canvas').getContext('webgl2'),debug=gl?.getExtension('WEBGL_debug_renderer_info');
      const gl1=document.createElement('canvas').getContext('webgl'),debug1=gl1?.getExtension('WEBGL_debug_renderer_info');
      const values:Record<string,unknown>={};
      for(const key of glKeys){
        const code=gl?.[key as keyof WebGL2RenderingContext];
        if(gl && typeof code==='number'){const v=gl.getParameter(code);values[key]=ArrayBuffer.isView(v)?Array.from(v as unknown as ArrayLike<number>):v;}
      }
      const a=await navigator.gpu?.requestAdapter();
      const gpu=a?{info:Object.fromEntries(['vendor','architecture','device','description'].map(k=>[k,a.info[k as keyof GPUAdapterInfo]])),
        limits:Object.fromEntries(gpuKeys.filter(k=>k in a.limits).map(k=>[k,a.limits[k as keyof GPUSupportedLimits]])),format:navigator.gpu.getPreferredCanvasFormat()}:null;
      return {version,ua:nav.userAgent,httpUA:h.ua,platform:nav.platform,chPlatform:ch?.platform??'',architecture:ch?.architecture??'',
        fullVersion:ch?.fullVersionList.find(x=>x.brand==='Chromium')?.version??'',
        httpFullVersion:/"Chromium";v="([\d.]+)"/.exec(h.versions??'')?.[1]??'',httpPlatform:String(h.platform??'').replaceAll('"',''),
        gl1Vendor:debug1?gl1!.getParameter(debug1.UNMASKED_VENDOR_WEBGL):null,gl1Renderer:debug1?gl1!.getParameter(debug1.UNMASKED_RENDERER_WEBGL):null,
        glVendor:debug?gl!.getParameter(debug.UNMASKED_VENDOR_WEBGL):null,glRenderer:debug?gl!.getParameter(debug.UNMASKED_RENDERER_WEBGL):null,
        gl:values,gpu,cpu:nav.hardwareConcurrency,ram:nav.deviceMemory,width:screen.width,height:screen.height,ratio:devicePixelRatio,workWidth:screen.availWidth,workHeight:screen.availHeight};
    },{glKeys:[...glKeys],gpuKeys:[...gpuKeys],version});
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{
      const timeout=new Promise<never>((_,fail)=>{timer=setTimeout(()=>fail(Error('O motor não respondeu à leitura das APIs.')),15000);});
      return {...assessPool(rows,await Promise.race([readingPromise,timeout]) as EngineReading,detailed,allowNativeLimits),
        ...(expected?.extended?{catalogDigest:expected.sha256,manualOnly:true as const}:{})};
    }finally{clearTimeout(timer);}
  }finally{try{await browser?.close();}finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}}
}
