import type {ExternalMeasurement} from '../shared/external-inspector';
import {profilePattern,threshold} from '../shared/profile-pattern';
import {audioBits,canvasSteps,noiseSurfaces, type NoiseSurface} from '../shared/identity';

const reference = [18,52,86,255,19,53,87,255];
const quantized = [20,52,88,255,20,52,88,255];
const fine = [18,52,86,255,18,52,86,255];
const cleanAudio = Array.from(new Float32Array([0.1234567, 0.1234567, 0, 0.5]));
const precisionTone = [Math.fround(1/3),Math.fround(1/3),0,0.5];
const precisionPixels = [1,1,1,255,1,1,1,255];
const canvasPrecisionReference = (step:number) => [step,step,step,255,0,0,0,255];
const quantizedAudio = (scale:number, signal=cleanAudio) => signal.map((sample,i) => {
  const scaled = sample * scale, lower = Math.floor(scaled);
  return (lower + Number(scaled - lower > (i % 2 ? 0.75 : 0.25))) / scale;
});

async function sample(key:NoiseSurface, custom:boolean,individual:boolean):Promise<number[]> {
  if (key === 'audio') {
    const audio = new OfflineAudioContext(1,128,48000);
    const src = audio.createBufferSource();
    src.buffer = audio.createBuffer(1,128,48000);
    if(individual)src.buffer.getChannelData(0).fill(cleanAudio[0],0,32);
    else src.buffer.getChannelData(0).set(custom ? precisionTone : cleanAudio);
    src.connect(audio.destination); src.start();
    return Array.from((await audio.startRendering()).getChannelData(0).slice(0,individual?32:4));
  }
  const canvas = document.createElement('canvas');
  canvas.width=individual?32:2; canvas.height=1;
  if (key === 'canvas') {
    const ctx=canvas.getContext('2d');
    if (!ctx) throw Error('Contexto 2D indisponível');
    ctx.fillStyle='#123456'; ctx.fillRect(0,0,2,1);
    ctx.fillStyle='#133557';ctx.fillRect(1,0,1,1);
    if(custom){ctx.fillStyle='#010101';ctx.fillRect(0,0,2,1);}
    if(individual){ctx.fillStyle='#12365a';ctx.fillRect(0,0,32,1);}
    return Array.from(ctx.getImageData(0,0,canvas.width,1).data);
  }
  const gl=canvas.getContext('webgl',{preserveDrawingBuffer:true});
  if (!gl) throw Error('Contexto WebGL indisponível');
  try {
    gl.clearColor(18/255,52/255,86/255,1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.SCISSOR_TEST);gl.scissor(1,0,1,1);
    gl.clearColor(19/255,53/255,87/255,1);gl.clear(gl.COLOR_BUFFER_BIT);
    const raw=new Uint8Array(8);
    gl.readPixels(0,0,2,1,gl.RGBA,gl.UNSIGNED_BYTE,raw);
    if (gl.getError()!==gl.NO_ERROR) throw Error('Falha em readPixels');
    const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PNG indisponível'))));
    const bitmap=await createImageBitmap(blob);
    try {
      const frame=new VideoFrame(bitmap,{timestamp:0});
      try {
        const pixels=new Uint8Array(8);
        await frame.copyTo(pixels,{format:'RGBA'});
        return [...raw,...pixels];
      } finally { frame.close(); }
    } finally { bitmap.close(); }
  } finally { gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}

async function read(key:NoiseSurface, custom:boolean,individual:boolean) {
  let timer:ReturnType<typeof setTimeout>|undefined;
  try {
    const timeout=new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Coleta expirada')),4500);});
    return JSON.stringify(await Promise.race([sample(key,custom,individual),timeout]));
  }
  catch (e) {return e instanceof DOMException ? e.name : 'Indisponível';}
  finally {clearTimeout(timer);}
}

async function measureAnalyser() {
  if(typeof OfflineAudioContext==='undefined')return {state:'API indisponível'};
  try {
    const ctx=new OfflineAudioContext(1,4096,48000);
    const source=ctx.createConstantSource(), node=ctx.createAnalyser();
    source.offset.value=cleanAudio[0];node.fftSize=256;node.smoothingTimeConstant=0;
    node.minDecibels=-38.5045;node.maxDecibels=-13.0045;
    source.connect(node).connect(ctx.destination);source.start();
    const suspended=ctx.suspend(2048/48000);
    const rendering=ctx.startRendering();
    // A blocked render rejects before it can reach the suspension.
    await Promise.race([suspended,rendering]);
    const time=new Float32Array(256),db=new Float32Array(128);
    const time8=new Uint8Array(256),db8=new Uint8Array(128);
    try {
      node.getFloatTimeDomainData(time);node.getByteTimeDomainData(time8);
      node.getFloatFrequencyData(db);node.getByteFrequencyData(db8);
    }
    finally {await ctx.resume();await rendering;}
    const toByte=(value:number)=>Math.min(255,Math.max(0,Math.floor(value)));
    const bytesAgree=time8[0]===toByte(128*(1+time[0])) &&
      db8[0]===toByte(255*(db[0]-node.minDecibels)/(node.maxDecibels-node.minDecibels));
    return {state:'Medido',time:time[0],dcDb:Number.isFinite(db[0])?db[0]:null,
      timeByte:time8[0],dcByte:db8[0],bytesAgree};
  } catch(e){return {state:e instanceof DOMException?e.name:'Falha de coleta'};}
}

function measurePixelPack(source:'default'|'renderbuffer'|'texture'='default') {
  const surface=document.createElement('canvas');
  surface.width=surface.height=1;
  const gl=surface.getContext('webgl2');
  if(!gl)return {state:'WebGL 2 indisponível'} as const;
  const buffer=gl.createBuffer();
  const fb=source==='default'?null:gl.createFramebuffer();
  const rb=source==='renderbuffer'?gl.createRenderbuffer():null;
  const tex=source==='texture'?gl.createTexture():null;
  try {
    if(source==='texture'){
      if(!fb || !tex)return {state:'Falha na criação da textura'} as const;
      gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.bindTexture(gl.TEXTURE_2D,tex);
      gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,1,1);
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)return {state:'Framebuffer incompleto'} as const;
    }
    if(source==='renderbuffer'){
      if(!fb || !rb)return {state:'Falha na criação do renderbuffer'} as const;
      gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.bindRenderbuffer(gl.RENDERBUFFER,rb);
      gl.renderbufferStorage(gl.RENDERBUFFER,gl.RGBA8,1,1);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.RENDERBUFFER,rb);
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)return {state:'Framebuffer incompleto'} as const;
    }
    gl.clearColor(19/255,53/255,87/255,1);gl.clear(gl.COLOR_BUFFER_BIT);
    const direct=new Uint8Array(4),packed=new Uint8Array(4);
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,direct);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER,buffer);gl.bufferData(gl.PIXEL_PACK_BUFFER,4,gl.STREAM_READ);
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,0);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER,0,packed);
    const error=gl.getError();
    const state=error?'Erro de leitura':direct.every((v,i)=>v===packed[i])?'Leituras iguais':'Divergentes';
    return {state,direct:Array.from(direct),packed:Array.from(packed),error};
  } finally {gl.deleteTexture(tex);gl.deleteRenderbuffer(rb);gl.deleteFramebuffer(fb);gl.deleteBuffer(buffer);gl.getExtension('WEBGL_lose_context')?.loseContext();}
}

export async function measureReadback(meta:ExternalMeasurement) {
  return Promise.all(noiseSurfaces.map(async key=>{
    const identity=meta.requested.mode==='manual'?meta.requested:undefined;
    const block=key==='canvas'?'canvasReadback':key==='audio'?'offlineAudio':null;
    const blocked=block && identity?.restrictions?.includes(block);
    const requested=blocked?'Block':identity?.noise?.includes(key)?'Noise':'Off';
    const custom = key==='audio' ? identity?.audioBits : key==='canvas' ? identity?.canvasStep : undefined;
    const individual=key!=='webglExport' && !!identity?.individualNoise?.includes(key);
    const seed=individual?profilePattern(meta.profileId,key as 'canvas'|'audio'):0;
    const first=await read(key,!!custom,individual),second=await read(key,!!custom,individual);
    let expected=JSON.stringify(key==='audio'?cleanAudio:key==='webglExport'?[...reference,...reference]:reference);
    const modified=JSON.stringify(key==='audio'?quantizedAudio(1048576):key==='webglExport'?[...quantized,...quantized]:quantized);
    const fineReference=JSON.stringify(key==='audio'?quantizedAudio(4194304):key==='webglExport'?[...fine,...fine]:fine);
    let precision:string|null=first===modified?'padrão':first===fineReference?'fino':null;
    let requestedPrecision:string|null=requested==='Noise'?(identity?.fineNoise?.includes(key)?'fino':'padrão'):null;
    if (custom) {
      // Two identical input samples on opposite phases reveal the actual grid.
      // Match the complete read against every supported precision independently.
      const audio=key==='audio';
      const candidates:readonly number[]=audio?audioBits:canvasSteps;
      const found=candidates.find(n=>first===JSON.stringify(audio ? quantizedAudio(2**n,precisionTone) : canvasPrecisionReference(n)));
      const label=(n:number)=>audio ? n+' bits' : 'passo '+n+'/255';
      precision=found===undefined?null:label(found);
      requestedPrecision=label(custom);
      expected=JSON.stringify(audio?precisionTone:precisionPixels);
    }
    if(individual){
      const audio=key==='audio', scale=1048576;
      const native=Array.from({length:32},()=>audio?[cleanAudio[0]]:[18,54,90,255]).flat();
      const values=native.map((v,i)=>{
        if(!audio && i%4===3)return v;
        const units=audio?v*scale:v/4, lo=Math.floor(units);
        const fraction=threshold(seed,audio?i:Math.floor(i/4),0,audio?0:i%4);
        return (lo+Number(units-lo>fraction))*(audio?1/scale:4);
      });
      expected=JSON.stringify(native);requestedPrecision='individual por UUID';
      precision=JSON.stringify(values)===first?requestedPrecision:null;
    }
    const observed=first===expected?'Off':precision?'Noise':first===(key==='audio'?'NotAllowedError':'SecurityError')?'Block':'Inconclusivo';
    const repeat=first===second && observed!=='Inconclusivo';
    const previous=meta.previousReadback?.[key];
    const pack=key==='webglExport'?measurePixelPack():undefined;
    const renderbufferPack=key==='webglExport'?measurePixelPack('renderbuffer'):undefined;
    const texturePack=key==='webglExport'?measurePixelPack('texture'):undefined;
    const expectedPixel=requested==='Noise'?(requestedPrecision==='fino'?[20,54,88,255]:[20,56,88,255]):[19,53,87,255];
    const attachmentsMatch=[pack,renderbufferPack,texturePack].every(v=>!v || v.state==='WebGL 2 indisponível' ||
      v.state==='Leituras iguais' && JSON.stringify(v.direct)===JSON.stringify(expectedPixel));
    const analyser=key==='audio'?await measureAnalyser():undefined;
    const scale=identity?.audioBits ? 2**identity.audioBits : requestedPrecision==='fino'?4194304:1048576;
    const units=cleanAudio[0]*scale,lo=Math.floor(units);
    const expectedTime=individual?(lo+Number(units-lo>threshold(seed,0,1,0)))/scale:Math.round(units)/scale;
    const analyserMatches=!analyser || (requested==='Block'?analyser.state==='NotAllowedError':
      analyser.state==='Medido' && analyser.bytesAgree && analyser.time===(requested==='Noise'?expectedTime:cleanAudio[0]) &&
      typeof analyser.dcDb==='number' && (requested!=='Noise' || Number.isInteger(analyser.dcDb*(scale/4096))));
    return {key,requested,precision,pack,renderbufferPack,texturePack,analyser,requestedPrecision,noiseAtStartup:meta.noiseAtStartup?.[key]??null,observed,first,repeat,
      previousMatch:previous?.startsWith('v2:') && repeat && requested===observed && precision===requestedPrecision ? previous==='v2:'+first : null,
      reference:expected,compatible:attachmentsMatch && analyserMatches && repeat && observed===requested && precision===requestedPrecision};
  }));
}
export type ReadbackRows=Awaited<ReturnType<typeof measureReadback>>;
