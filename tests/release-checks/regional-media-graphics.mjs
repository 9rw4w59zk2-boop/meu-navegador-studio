import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import {once} from 'node:events';
import {join} from 'node:path';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';
import selfsigned from 'selfsigned';
import {forwardSyntheticPage,isolatedStudio} from './isolated-studio.mjs';

async function measurement(){
  if(location.pathname.startsWith('/regional-only/')){
    return new Promise(resolve=>navigator.geolocation.getCurrentPosition(
      p=>resolve({geo:[p.coords.latitude,p.coords.longitude,p.coords.accuracy]}),
      e=>resolve({geo:e.code}),{timeout:8000}));
  }
  const devices=await navigator.mediaDevices.enumerateDevices();
  const graphics=['webgl','webgl2'].map(type=>{
    const gl=document.createElement('canvas').getContext(type);
    const ext=gl.getExtension('WEBGL_debug_renderer_info');
    gl.clearColor(1,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);
    const pixel=new Uint8Array(4);
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
    return {labels:[gl.getParameter(gl.VENDOR),gl.getParameter(gl.RENDERER),ext&&gl.getParameter(ext.UNMASKED_VENDOR_WEBGL),ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)],pixel:[...pixel]};
  });
  const hints=await navigator.userAgentData.getHighEntropyValues(['fullVersionList']);
  const permission=(await navigator.permissions.query({name:'geolocation'})).state;
  const out={permission,devices:devices.map(d=>({kind:d.kind,id:d.deviceId,labeled:!!d.label})),graphics,ua:navigator.userAgent,hints};
  if(location.pathname.includes('granted')){
    out.geo=await new Promise(resolve=>navigator.geolocation.getCurrentPosition(
      p=>resolve([p.coords.latitude,p.coords.longitude,p.coords.accuracy]),e=>resolve(e.code),{timeout:8000}));
    if(location.search!=='?real'){
      const s=await navigator.mediaDevices.getUserMedia({audio:true,video:location.pathname.includes('strict')});
      try {out.track=s.getTracks().every(t=>t.readyState==='live'&&devices.some(d=>d.kind===t.kind+'input'&&d.deviceId===t.getSettings().deviceId&&d.label===t.label));out.trackKinds=s.getTracks().map(t=>t.kind).sort();}
      finally{s.getTracks().forEach(t=>t.stop());}
    }
  }
  return out;
}
const records=new Map(),servers=[],observerExits=[];
async function listen(server){servers.push(server);server.listen(0,'127.0.0.1');await once(server,'listening');return server.address().port;}
try{
  const cert=await selfsigned.generate([{name:'commonName',value:'geo.qa.invalid'}],{extensions:[
    {name:'basicConstraints',cA:true},{name:'subjectAltName',altNames:[{type:2,value:'geo.qa.invalid'}]}]});
  const geoPort=await listen(https.createServer({key:cert.private,cert:cert.cert},(req,res)=>{
    observerExits.push(req.socket.remoteAddress);
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({ip:'192.0.2.10',latitude:42.44,longitude:19.26,...(req.url==='/measured'?{accuracy:45000}:{}),country_code:'ME',timezone:{id:'Europe/Podgorica'}}));
  }));
  const handler=async(req,res)=>{
    if(req.method==='POST'){
      let body='';for await(const chunk of req)body+=chunk;
      records.set(req.url,{...JSON.parse(body),headers:req.headers});res.writeHead(204).end();return;
    }
    res.writeHead(200,{'Content-Type':'text/html','Accept-CH':'Sec-CH-UA-Full-Version-List','Cache-Control':'no-store'});
    res.end('<script>('+measurement.toString()+')().catch(e=>({error:e.message})).then(v=>fetch(location.href,{method:"POST",body:JSON.stringify(v)}))</script>');
  };
  const ports=[await listen(http.createServer(handler)),await listen(http.createServer(handler)),await listen(http.createServer(handler))];
  const proxy=http.createServer((req,res)=>{
    const u=new URL(req.url);
    if(u.hostname!=='127.0.0.1'||!ports.includes(+u.port)){res.writeHead(403).end();return;}
    const f=http.request(u,{method:req.method,headers:req.headers},r=>{res.writeHead(r.statusCode,r.headers);r.pipe(res);});
    f.on('error',()=>res.destroy());req.pipe(f);
  });
  proxy.on('connect',(req,socket,head)=>{
    if(req.url!=='geo.qa.invalid:'+geoPort){socket.destroy();return;}
    const upstream=net.connect({host:'127.0.0.1',port:geoPort,localAddress:'127.0.0.2'},()=>{
      socket.write('HTTP/1.1 200 Connection established\r\n\r\n');upstream.write(head);socket.pipe(upstream).pipe(socket);
    });
    socket.on('error',()=>upstream.destroy());socket.on('close',()=>upstream.destroy());upstream.on('error',()=>socket.destroy());
  });
  const proxyPort=await listen(proxy);
  await isolatedStudio('--source',async({open,close,root})=>{
    const ca=join(root,'qa.crt');await writeFile(ca,cert.cert);
    process.env.NODE_EXTRA_CA_CERTS=ca;
    let {page,catalog}=await open();
    const api=(advanced,m,...args)=>page.evaluate(([a,m,args])=>window.desktop[a?'advancedProfiles':'profiles'][m](...args),[advanced,m,args]);
    const adv=(m,...args)=>page.evaluate(([m,args])=>window.desktop.advanced.call(m,args),[m,args]);
    const [engine]=JSON.parse(await readFile('resources/engine-packages/bundled.json','utf8'));
    const bin=join(catalog,'managed-engines',engine,'chrome.exe');
    if(process.argv.includes('--region-only')){
      for(const advanced of [false,true]){
        const id=await api(advanced,'create',{engine:'privacy160',name:'QA regional',home:'',group:'QA'});
        await api(advanced,'setProxy',id,{scheme:'http',host:'127.0.0.1',port:proxyPort},'none');
        const folder=join(catalog,...(advanced?['workspaces','advanced']:[]),'chromium160-profiles',id);
        await mkdir(join(folder,'Default'),{recursive:true});
        const origin='http://127.0.0.1:'+ports[0];
        const key=origin+',*';
        await writeFile(join(folder,'Default','Preferences'),JSON.stringify({profile:{content_settings:{exceptions:{
          geolocation:{[key]:{setting:1}},geolocation_with_options:{[key]:{setting:{approximate:1,precise:1}}}
        }}}}),{flag:'wx'});
        for(const endpoint of ['measured','unknown']){
          await api(advanced,'setIdentity',id,{version:1,mode:'manual',languages:[],referenceTimeZone:null,webRTC:'inherit',
            ipRegion:{endpoint:'https://geo.qa.invalid:'+geoPort+'/'+endpoint,zone:true,requireProxy:true,location:true}});
          const mark=observerExits.length;
          const path='/regional-only/'+advanced+'/'+endpoint;
          try{
            await api(advanced,advanced?'openLaboratory':'openNormal',id);
            await forwardSyntheticPage(bin,folder,origin+path);
            const end=Date.now()+15000;
            while(!records.has(path)&&Date.now()<end)await sleep(150);
            assert.deepEqual(records.get(path)?.geo,endpoint==='measured'?[42.44,19.26,45000]:2,path);
            assert.deepEqual(observerExits.slice(mark),['127.0.0.2']);
            console.log(path,records.get(path).geo);
          }finally{await api(advanced,'close',id);}
        }
      }
      return;
    }
    const labels={vendor:'QA Vendor',renderer:'QA Renderer',unmaskedVendor:'QA Adapter Vendor',unmaskedRenderer:'QA Adapter Renderer'};
    const identity={version:1,mode:'manual',languages:[],referenceTimeZone:null,webRTC:'inherit',geolocation:'ask',
      ipRegion:{endpoint:'https://geo.qa.invalid:'+geoPort+'/',zone:true,requireProxy:true,location:true},maskWebgl:true,webglLabels:labels,
      fullUserAgent:true,virtualCameras:0,virtualAudio:{inputs:2,outputs:1}};
    await adv('salvarConfig',{usarListaDeProxies:false,testarProxyAntes:false,conferirIp:false,reabrirSeCair:false,limparRamAuto:false});
    // Exercise the exact segmented control that used to map Mask to compatible.
    await page.getByRole('button',{name:'Novo perfil',exact:true}).click();
    const editor=page.locator('dialog.profile-editor');
    await editor.getByLabel('Nome do perfil').fill('QA editor Mask');
    await editor.getByRole('tab',{name:'Hardware e Fingerprint'}).click();
    await editor.getByRole('group',{name:'WebGL Metadata'}).getByRole('radio',{name:'Mask',exact:true}).check();
    await editor.getByRole('button',{name:'Criar',exact:true}).click();
    await editor.waitFor({state:'hidden'});
    const editorProfile=(await api(false,'list')).find(p=>p.name==='QA editor Mask');
    const editorSettings=await api(false,'getIdentity',editorProfile.id);
    assert.equal(editorSettings.maskWebgl,true);assert.equal(editorSettings.graphics,undefined);
    console.log('Editor Normal: Mask estrito salvo');
    const ids=[],previous=new Map();
    for(const a of [false,true]){
      const key=a?'advanced':'normal';
      const id=a?(await adv('criarEmMassa',{quantidade:1,nomeBase:key,comecarDe:1,sistema:'windows',etiqueta:'QA',modoProxy:'lista',listaProxies:'http://127.0.0.1:'+proxyPort,tipoProxy:'http',privacidade:'personalizada',ajustesPrivacidade:{canvas:'off',audio:'off',webglImage:'off',webglMetadata:'off',fontes:'off',graficos:'off',hardware:'off',identidadeNormal:identity},abrirAoCriar:false}), (await adv('listarPerfis'))[0]?.id):await api(false,'create',{engine:'privacy160',name:key,home:'',group:'QA'});
      assert.ok(id,key);
      if(!a){await api(a,'setProxy',id,{scheme:'http',host:'127.0.0.1',port:proxyPort},'none');await api(a,'setIdentity',id,identity);}
      ids.push(id);
      const folder=join(catalog,...(a?['workspaces','advanced']:[]),'chromium160-profiles',id,'Default');
      await mkdir(folder,{recursive:true});
      const grants=Object.fromEntries(ports.slice(0,2).map(p=>['http://127.0.0.1:'+p+',*',{setting:1}]));
      await writeFile(join(folder,'Preferences'),JSON.stringify({profile:{content_settings:{exceptions:{media_stream_mic:grants,media_stream_camera:grants,geolocation:grants,
        geolocation_with_options:Object.fromEntries(Object.keys(grants).map(k=>[k,{setting:{approximate:1,precise:1}}]))}}}}),{flag:'wx'});
    }
    for(const phase of ['custom','restart','strict','real','off']){
      if(phase==='restart'){await close();({page,catalog}=await open());assert.ok((await adv('listarPerfis')).some(p=>p.id===ids[1]));}
      for(const a of [false,true]){
        const key=a?'advanced':'normal',id=ids[+a],folder=join(catalog,...(a?['workspaces','advanced']:[]),'chromium160-profiles',id);
        let config=identity;
        if(['strict','real','off'].includes(phase)){
          const {webglLabels,maskWebgl,fullUserAgent,virtualCameras,virtualAudio,...rest}=identity;
          config=phase==='strict'?{...rest,maskWebgl,virtualCameras:1,virtualAudio:{inputs:2,outputs:0}}:phase==='real'?{...rest,nativeWebglInfo:true}:rest;
          await api(a,'setIdentity',id,config);
        }
        const saved=await api(a,'getIdentity',id);assert.deepEqual(saved,config);
        const visits=phase==='custom'?[2,0,1]:[0];
        const mark=observerExits.length;
        for(const [n,i] of visits.entries()){
          const path='/'+key+'-'+phase+'-'+(i===2?'ask':'granted')+i+(['off','real'].includes(phase)?'?real':'');
          const url='http://127.0.0.1:'+ports[i]+path;
          if(!n){if(a){await adv('definirSite',id,url);await adv('abrirPerfis',[id]);}else await api(a,'openNormal',id);}
          if(!a||n)await forwardSyntheticPage(bin,folder,url);
          const end=Date.now()+25000;while(!records.has(path)&&Date.now()<end)await sleep(150);
          const data=records.get(path);assert.ok(data,path+' sem resposta');assert.ok(!data.error,path+' '+data.error);
          const full=data.hints.fullVersionList.find(x=>x.brand==='Chromium').version;
          assert.equal(full,'160.0.8176.0');assert.ok(data.headers['sec-ch-ua-full-version-list']?.includes(full));
          assert.equal(data.ua,data.headers['user-agent']);assert.ok(data.ua.includes('Chrome/'+(config.fullUserAgent?full:'160.0.0.0')));
          for(const gl of data.graphics){
            assert.deepEqual(gl.pixel,[255,0,0,255]);
            if(['custom','restart'].includes(phase))assert.deepEqual(gl.labels,Object.values(labels));
            if(['strict','off'].includes(phase))assert.deepEqual(gl.labels.slice(2),[null,null]);
            if(phase==='real')assert.ok(gl.labels.every(Boolean));
          }
          if(i===2){assert.equal(data.permission,'prompt');assert.ok(data.devices.every(d=>!d.labeled));}
          else{
            assert.equal(data.permission,'granted');
            assert.equal(data.geo,2,path+' localização');
            if(config.virtualAudio){
              for(const [kind,count] of Object.entries({videoinput:config.virtualCameras,audioinput:config.virtualAudio.inputs,audiooutput:config.virtualAudio.outputs}))
                assert.equal(data.devices.filter(d=>d.kind===kind).length,count,path+' '+kind);
              assert.equal(data.track,true,path+' track');
              assert.deepEqual(data.trackKinds,config.virtualCameras?['audio','video']:['audio']);
              const id=data.devices.find(d=>d.kind==='audioinput'&&d.id!=='default').id;
              if(phase==='custom'&&i===0)previous.set(key,id);
              if(phase==='custom'&&i===1)assert.notEqual(id,previous.get(key));
              if(phase==='restart')assert.equal(id,previous.get(key));
            }
          }
          console.log(path,'OK');
        }
        assert.deepEqual(observerExits.slice(mark),['127.0.0.2']);
        if(a)await adv('encerrarTodos');else await api(a,'close',id);
      }
    }
  });
}finally{for(const s of servers){s.closeAllConnections?.();s.close();}}
