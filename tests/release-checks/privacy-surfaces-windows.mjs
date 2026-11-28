import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {forwardSyntheticPage,isolatedStudio} from './isolated-studio.mjs';

async function measure() {
  const limit=(probe,step)=>Promise.race([probe,new Promise((_,fail)=>setTimeout(()=>fail(Error('timeout '+step)),8000))]);
  const canvas=document.createElement('canvas');
  canvas.width=64;canvas.height=32;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='rgb(77,127,157)';ctx.fillRect(0,0,64,32);
  const pixels=ctx.getImageData(0,0,64,32).data;
  let changed=0;
  for(let i=0;i<pixels.length;i+=4)if(pixels[i]!==77||pixels[i+1]!==127||pixels[i+2]!==157)changed++;
  const g=document.createElement('canvas');
  g.width=64;g.height=32;
  const gl=g.getContext('webgl2',{preserveDrawingBuffer:true,antialias:false});
  let glRead=null,glExport=null,metadata=null;
  if(gl){
    gl.clearColor(77/255,127/255,157/255,1);gl.clear(gl.COLOR_BUFFER_BIT);
    const raw=new Uint8Array(64*32*4);gl.readPixels(0,0,64,32,gl.RGBA,gl.UNSIGNED_BYTE,raw);
    glRead=0;
    for(let i=0;i<raw.length;i+=4)if(raw[i]!==77||raw[i+1]!==127||raw[i+2]!==157)glRead++;
    glExport=await limit(new Promise(done=>g.toBlob(blob=>done(blob?.size??null))),'WebGL export');
    metadata=!!gl.getExtension('WEBGL_debug_renderer_info');
  }
  const graphicsInfo=['webgl','webgl2'].map(api=>{
    const context=document.createElement('canvas').getContext(api);
    if (!context) return null;
    const info=context.getExtension('WEBGL_debug_renderer_info');
    return {api, publicLabels:[context.getParameter(context.VENDOR),context.getParameter(context.RENDERER)],
      vendorAvailable:!!info && !!context.getParameter(info.UNMASKED_VENDOR_WEBGL),
      rendererAvailable:!!info && !!context.getParameter(info.UNMASKED_RENDERER_WEBGL)};
  });
  let audio='unavailable', audioRamp=null;
  try{
    const offline=new OfflineAudioContext(1,2048,44100);
    const buffer=offline.createBuffer(1,2048,44100);
    buffer.getChannelData(0).fill(0.123456);
    const original=Math.fround(0.123456);
    const source=offline.createBufferSource();source.buffer=buffer;source.connect(offline.destination);source.start();
    const result=(await limit(offline.startRendering(),'offline audio')).getChannelData(0);
    audio=result.reduce((n,sample)=>n+Number(sample!==original),0);
    const ramp=new OfflineAudioContext(1,2048,44100);
    const values=Float32Array.from({length:2048},(_,i)=>((i%511)-255)/517);
    const input=ramp.createBuffer(1,values.length,44100);
    input.copyToChannel(values,0);
    const node=ramp.createBufferSource();node.buffer=input;node.connect(ramp.destination);node.start();
    const rendered=await limit(ramp.startRendering(),'rampa');
    const copied=new Float32Array(values.length);rendered.copyFromChannel(copied,0);
    const samples=rendered.getChannelData(0);
    audioRamp={channel:samples.reduce((n,v,i)=>n+Number(v!==values[i]),0),
      copy:copied.reduce((n,v,i)=>n+Number(v!==values[i]),0)};
  }catch(error){audio=error.name;}
  let localFont;
  try{await limit(new FontFace('QA','local("Georgia")').load(),'local font');localFont=true;}catch{localFont=false;}
  const devices=await limit(navigator.mediaDevices.enumerateDevices(),'media devices');
  const gpu=await limit(navigator.gpu?.requestAdapter(),'WebGPU');
  return {canvasChanged:changed,glRead,glExport,metadata,graphicsInfo,audio,audioRamp,localFont,adapter:!!gpu,
    gpuInfo:gpu?Object.fromEntries(['vendor','architecture','device','description'].map(k=>[k,!!gpu.info?.[k]])):null,
    devices:devices.map(d=>d.kind),
    labeled:devices.filter(d=>d.label).length,
    aliased:devices.filter(d=>d.label.startsWith('QA ') && d.toJSON().label===d.label).length};
}

const receipts=new Map();
const server=createServer(async(req,res)=>{
  if(req.method==='POST'){
    const blocks=[];for await(const block of req)blocks.push(block);
    receipts.set(req.url,JSON.parse(Buffer.concat(blocks).toString()));
    res.writeHead(204).end();return;
  }
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
  res.end('<!doctype html><body><script>('+measure.toString()+')().catch(e=>({error:e.message})).then(result=>fetch(location.pathname,{method:"POST",body:JSON.stringify(result)}))</script>');
});
server.listen(0,'127.0.0.1');await once(server,'listening');
const url='http://127.0.0.1:'+server.address().port;
// Seed consent only on the disposable local test origin to observe enumeration
// after permission. Return counts only, without recording device labels.
async function syntheticConsent(catalog,mode,id) {
  const dir=join(mode==='normal'?catalog:join(catalog,'workspaces','advanced'),'chromium160-profiles',id,'Default');
  await mkdir(dir,{recursive:true});
  const grant={[url+',*']:{setting:1}};
  await writeFile(join(dir,'Preferences'),JSON.stringify({profile:{content_settings:{exceptions:{
    media_stream_mic:grant,media_stream_camera:grant}}}}),{flag:'wx'});
}
try {
  await isolatedStudio(process.argv[2]??'--source',async({open})=>{
    const {page,catalog}=await open();
    const profiles=(method,...args)=>page.evaluate(([m,a])=>window.desktop.profiles[m](...a),[method,args]);
    const advanced=(method,...args)=>page.evaluate(([m,a])=>window.desktop.advanced.call(m,a),[method,args]);
    const [engine]=JSON.parse(await readFile('resources/engine-packages/bundled.json','utf8'));
    await advanced('salvarConfig',{conferirIp:false,testarProxyAntes:false,reabrirSeCair:false,usarListaDeProxies:false,limparRamAuto:false});
    for(const mode of ['normal','advanced']){
      for(const variant of ['native','protected','blockAudio']){
        const idSettings=variant==='native'?{version:1,mode:'automatic'}:{version:1,mode:'manual',languages:[],webRTC:'inherit',referenceTimeZone:null,
          ...(variant==='blockAudio'?{restrictions:['offlineAudio']}:{noise:['canvas','audio','webglExport'],individualNoise:['canvas','audio'],graphics:'reduced',fonts:'reduced',maskWebgl:true,deviceName:'QA',virtualCameras:2,virtualAudio:{inputs:2,outputs:2}})};
        const path='/'+mode+'-'+variant;
        let id;
        try{
          if(mode==='normal'){
            id=await profiles('create',{name:path.slice(1),group:'QA',engine:'privacy160',home:''});
            await profiles('setIdentity',id,idSettings);
            if(variant==='protected')await syntheticConsent(catalog,mode,id);
            await profiles('openNormal',id);
            await forwardSyntheticPage(join(catalog,'managed-engines',engine,'chrome.exe'),join(catalog,'chromium160-profiles',id),url+path);
          }else{
            const ajustes={canvas:'off',audio:'off',webglImage:'off',webglMetadata:'off',fontes:'off',graficos:'off',hardware:'off',identidadeNormal:idSettings};
            const created=await advanced('criarEmMassa',{quantidade:1,nomeBase:path.slice(1),comecarDe:1,sistema:'windows',modoProxy:'nenhum',tipoProxy:'http',etiqueta:'QA',privacidade:'personalizada',ajustesPrivacidade:ajustes,abrirAoCriar:false});
            assert.equal(created.criados,1);id=(await advanced('listarPerfis')).find(p=>p.nome.startsWith(path.slice(1))).id;
            if(variant==='protected')await syntheticConsent(catalog,mode,id);
            await advanced('definirSite',id,url+path);await advanced('abrirPerfis',[id]);
          }
          for(let i=0;i<200 && !receipts.has(path);i++)await wait(300);
          const result=receipts.get(path);assert.ok(result,'Sem retorno da página '+path);
          console.log(path,JSON.stringify(result));
          assert.equal(result.error,undefined,path);
          if(variant==='blockAudio')assert.equal(result.audio,'NotAllowedError');
          if(variant==='native'){
            assert.equal(result.canvasChanged,0);assert.equal(result.glRead,0);
            assert.deepEqual(result.audioRamp,{channel:0,copy:0});
          }
          if(variant==='protected'){
            assert.ok(result.audioRamp.channel>0 && result.audioRamp.copy>0,'Nenhuma diferença na rampa de áudio');
            assert.deepEqual(result.graphicsInfo.map(info=>info.api),['webgl','webgl2']);
            for(const info of result.graphicsInfo){
              assert.equal(info.vendorAvailable,false);
              assert.equal(info.rendererAvailable,false);
            }
            assert.ok(result.canvasChanged>0 && result.glRead>0);
            assert.ok(result.glExport>0);
            assert.equal(result.adapter,true);
            assert.ok(result.labeled>0);
            assert.equal(result.aliased,result.labeled);
            for(const kind of ['videoinput','audioinput','audiooutput'])
              assert.equal(result.devices.filter(device=>device===kind).length,2,kind);
            if(receipts.get('/'+mode+'-native').localFont)assert.equal(result.localFont,false);
            assert.ok(Object.values(result.gpuInfo).every(value=>!value));
          }
        } catch(error){console.error(path,error.message);throw error;} finally{
          if(id && mode==='normal')await profiles('close',id);
          if(mode==='advanced')await advanced('encerrarTodos');
        }
      }
    }
  });
}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
