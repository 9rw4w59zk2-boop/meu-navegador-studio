import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Module,{createRequire} from 'node:module';
import {once} from 'node:events';
import {createServer as httpServer} from 'node:http';
import {createServer as httpsServer} from 'node:https';
import {connect} from 'node:net';
import {getCACertificates,setDefaultCACertificates} from 'node:tls';
import test from 'node:test';
import {build} from 'esbuild';
import selfsigned from 'selfsigned';
import {chromium} from 'playwright-core';

async function load(file) {
  const {outputFiles}=await build({entryPoints:[file],platform:'node',format:'cjs',bundle:true,write:false});
  const module=new Module(file);
  module.require=createRequire(import.meta.url);
  module._compile(outputFiles[0].text,file);
  return module.exports;
}
const {applyIpLocation,parseIpRegion,readIpRegion}=await load('src/main/ip-region.ts');
const {normalRegion}=await load('src/main/normal-region.ts');
const {validateIdentity}=await load('src/shared/identity.ts');
const data={ip:'203.0.113.19',country_code:'BR',timezone:{id:'America/Sao_Paulo'},latitude:-22.9,longitude:-43.2};
const policy={endpoint:'https://ipwho.is/',zone:true,proxyLocale:true,location:true};
const parse=(fields={},options=policy)=>parseIpRegion(JSON.stringify({...data,...fields}),options);

test('keeps regional data and diagnostic coordinates when the radius is missing or invalid',()=>{
  for(const accuracy of [undefined,null,0,-1,'23000']){
    const region=parse({accuracy});
    assert.deepEqual([region.ip,region.country,region.zone,region.locale],[data.ip,'BR','America/Sao_Paulo','pt-BR']);
    assert.deepEqual(region.estimate,{latitude:data.latitude,longitude:data.longitude,accuracy:null});
    assert.equal(region.position,undefined);
    assert.match(region.locationProblem,/raio de precisão/);
  }
  assert.equal(parse({accuracy:23000}).position.accuracy,23000);
  assert.equal(parse({accuracy:23000},{...policy,location:false}).position,undefined);
});

test('distinguishes invalid coordinates from invalid regional responses',()=>{
  for(const latitude of [null,'-22.9',91]){
    const region=parse({latitude,accuracy:23000});
    assert.equal(region.position,undefined);
    assert.equal(region.estimate,undefined);
    assert.match(region.locationProblem,/coordenadas válidas/);
  }
  assert.throws(()=>parse({ip:'invalid'}),/endereço IP/);
  assert.throws(()=>parse({success:false}),/endereço IP/);
  assert.throws(()=>parseIpRegion('not JSON',policy),SyntaxError);
  assert.throws(()=>parse({timezone:'Invalid/Zone'}),RangeError);
});

test('saved identity round-trips after a regional lookup without storing the estimate',()=>{
  const identity=validateIdentity({version:1,mode:'manual',languages:[],webRTC:'inherit',referenceTimeZone:null,
    geolocation:'allow',locationOrigins:['https://example.org'],ipRegion:{...policy,requireProxy:true}});
  const saved=JSON.stringify(identity);
  const reloaded=validateIdentity(JSON.parse(saved));
  assert.deepEqual(reloaded.ipRegion,{...policy,requireProxy:true});
  assert.deepEqual(reloaded.locationOrigins,['https://example.org']);
  parse({},reloaded.ipRegion);
  assert.equal(JSON.stringify(reloaded),saved);
});

async function listen(server,t) {
  const sockets=new Set();
  server.on('connection',socket=>{
    sockets.add(socket);
    socket.once('close',()=>sockets.delete(socket));
  });
  await once(server.listen(0,'127.0.0.1'),'listening');
  t.after(()=>new Promise(resolve=>{
    server.close(resolve);
    for(const socket of sockets)socket.destroy();
  }));
  return server.address().port;
}

test('regional HTTPS reads directly or through authenticated CONNECT and never retries outside the route',async t=>{
  const {private:key,cert}=await selfsigned.generate([{name:'commonName',value:'127.0.0.1'}],
    {extensions:[{name:'subjectAltName',altNames:[{type:7,ip:'127.0.0.1'}]}]});
  const ca=getCACertificates('default');
  setDefaultCACertificates([...ca,cert]);
  t.after(()=>setDefaultCACertificates(ca));
  let reads=0;
  const observer=await listen(httpsServer({key,cert},(request,response)=>{
    reads++;
    assert.equal(request.headers['proxy-authorization'],undefined);
    response.writeHead(request.url==='/limit'?429:request.url==='/outage'?503:200,{'content-type':'application/json'});
    response.end(JSON.stringify(data));
  }),t);
  const credentials={username:'test-account',password:'test-secret'};
  const expected='Basic '+Buffer.from('test-account:test-secret').toString('base64');
  const proxy=await listen(httpServer().on('connect',(request,socket,head)=>{
    if(request.headers['proxy-authorization']!==expected){
      socket.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="test"\r\n\r\n');
      return;
    }
    assert.equal(request.url,'127.0.0.1:'+observer);
    const upstream=connect(observer,'127.0.0.1',()=>{
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      upstream.write(head);
      socket.pipe(upstream).pipe(socket);
    });
    socket.on('close',()=>upstream.destroy());
    upstream.on('error',()=>socket.destroy());
  }),t);
  const endpoint={scheme:'http',host:'127.0.0.1',port:proxy};
  const regional={...policy,endpoint:'https://127.0.0.1:'+observer};
  assert.equal((await normalRegion(regional)).ip,data.ip);
  assert.deepEqual((await normalRegion({...regional,requireProxy:true},undefined,endpoint,credentials)).estimate,
    {latitude:data.latitude,longitude:data.longitude,accuracy:null});
  await assert.rejects(normalRegion({...regional,requireProxy:true}),/proxy obrigatório/);
  await assert.rejects(normalRegion({...regional,requireProxy:true},undefined,endpoint),error=>
    /autent|credenc/i.test(error.message)&&!error.message.includes(credentials.password));
  await assert.rejects(normalRegion({...regional,endpoint:regional.endpoint+'/limit'},undefined,endpoint,credentials),/HTTP 429/);
  await assert.rejects(normalRegion({...regional,endpoint:regional.endpoint+'/outage'}),/HTTP 503/);
  assert.equal(reads,4);
});

test('Advanced route reports HTTP 429 and rejects redirected or unrelated requests',async()=>{
  let routeHandler;
  const frame={};
  const page={
    mainFrame:()=>frame,
    route:async (_,handler)=>{routeHandler=handler;},
    context:()=>({newCDPSession:async()=>({send:async()=>{}})}),
    goto:async()=>({ok:()=>false,status:()=>429})
  };
  await assert.rejects(readIpRegion(page,policy),/HTTP 429/);
  for(const [url,redirected,expected] of [[policy.endpoint,false,'continue'],[policy.endpoint,true,'abort'],
    ['https://example.org/',false,'abort']]){
    const request=()=>({isNavigationRequest:()=>true,frame:()=>frame,redirectedFrom:()=>redirected,url:()=>url});
    assert.equal(await routeHandler({request,continue:()=> 'continue',abort:()=> 'abort'}),expected);
  }
});

test('Advanced applies the origin permission and valid position before navigation',async()=>{
  const calls=[];
  const context={
    browser:()=>({newBrowserCDPSession:async()=>({send:async(method,params)=>calls.push([method,params]),detach:async()=>{}})}),
    setGeolocation:async value=>calls.push(['position',value])
  };
  const valid=parse({accuracy:23000});
  await applyIpLocation(context,valid,'allow',['https://example.org']);
  assert.deepEqual(calls.splice(0),[['Browser.setPermission',{permission:{name:'geolocation'},origin:'https://example.org',setting:'granted'}],
    ['position',valid.position]]);
  await applyIpLocation(context,parse(),'allow',['https://example.org']);
  assert.deepEqual(calls,[['Browser.setPermission',{permission:{name:'geolocation'},origin:undefined,setting:'denied'}]]);
});

test('Chromium receives the IP position and blocks the device fallback in a new tab',
  {skip:!process.env.STUDIO_CHROME},async t=>{
    const port=await listen(httpServer((_,res)=>res.end('test')),t);
    const folder=await mkdtemp(join(tmpdir(),'studio-ip-region-'));
    t.after(()=>rm(folder,{recursive:true,force:true}));
    const launch=()=>chromium.launchPersistentContext(folder,{executablePath:process.env.STUDIO_CHROME,args:['--no-sandbox']});
    const origin='http://127.0.0.1:'+port;
    const valid=parse({accuracy:23000});
    const context=await launch();
    try{
      await applyIpLocation(context,valid,'allow',[origin]);
      const page=await context.newPage();
      await page.goto(origin);
      assert.equal(await page.evaluate(()=>navigator.permissions.query({name:'geolocation'}).then(p=>p.state)),'granted');
      assert.deepEqual(await position(page),[data.latitude,data.longitude,23000]);
    }finally{await context.close();}

    const blocked=await launch();
    try{
      await applyIpLocation(blocked,parse());
      const page=await blocked.newPage();
      await page.goto(origin);
      assert.equal(await position(page),1);
    }finally{await blocked.close();}
  });

function position(page){
  return page.evaluate(()=>new Promise(resolve=>navigator.geolocation.getCurrentPosition(
    ({coords})=>resolve([coords.latitude,coords.longitude,coords.accuracy]),
    error=>resolve(error.code),{timeout:3000})));
}
