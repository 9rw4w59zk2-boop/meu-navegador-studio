const $ = id => document.getElementById(id);
const worker = new Worker('./pintura.js');
const offscreen = $('preview').transferControlToOffscreen();
const stampReady = new Promise((ok,fail)=>{
  worker.onmessage=e=>ok(e.data.stamp);
  worker.onerror=()=>fail(Error('Falha no worker'));
});
worker.postMessage({surface:offscreen},[offscreen]);

async function image() {
  const stamp=await createImageBitmap(await stampReady);
  const exported=new Promise((ok,fail)=>{
    worker.onmessage=e=>e.data.error?fail(new DOMException('Exportação recusada',e.data.error)):ok(e.data.png);
  });
  worker.postMessage({stamp},[stamp]);
  const blob=await exported;
  const decoded=await createImageBitmap(blob);
  try{
    const surface=new OffscreenCanvas(decoded.width,decoded.height);
    const pen=surface.getContext('2d');
    pen.drawImage(decoded,0,0);
    const bytes=pen.getImageData(0,0,decoded.width,decoded.height).data;
    if(bytes.length!==4096 || bytes.some((b,i)=>b!==[18,52,86,255][i%4]))throw Error('Pixels divergentes');
    return 'PNG 32 × 32 íntegro';
  }finally{decoded.close();}
}

async function audio() {
  const ctx=new OfflineAudioContext(1,512,48000);
  for (const level of [0.125,0.375]) {
    const src=ctx.createBufferSource();
    src.buffer=ctx.createBuffer(1,512,48000);src.buffer.getChannelData(0)[128]=level;
    src.connect(ctx.destination);src.start();
  }
  const data=(await ctx.startRendering()).getChannelData(0);
  if(data.some((v,i)=>v!==(i===128?0.5:0)))throw Error('Amostras divergentes');
  return '512 amostras · pico 0,5';
}

function gl() {
  const g=$('scene').getContext('webgl2');
  if(!g)return 'Contexto indisponível';
  const program=g.createProgram();
  for(const [kind,text] of [[g.VERTEX_SHADER,'#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}'],
    [g.FRAGMENT_SHADER,'#version 300 es\nprecision mediump float;out vec4 col;void main(){col=vec4(0.,1.,0.,1.);}']]){
    const shader=g.createShader(kind);g.shaderSource(shader,text);g.compileShader(shader);
    if(!g.getShaderParameter(shader,g.COMPILE_STATUS))throw Error('Shader inválido');
    g.attachShader(program,shader);g.deleteShader(shader);
  }
  g.linkProgram(program);
  try{
    if(!g.getProgramParameter(program,g.LINK_STATUS))throw Error('Falha no programa');
    g.useProgram(program);g.drawArrays(g.TRIANGLES,0,3);
    const px=new Uint8Array(4);g.readPixels(8,8,1,1,g.RGBA,g.UNSIGNED_BYTE,px);
    if(px.join(',')!=='0,255,0,255'||g.getError()||g.isContextLost())throw Error('Desenho divergente');
    return 'Triângulo verde íntegro';
  }finally{g.deleteProgram(program);}
}

async function gpu() {
  if(!navigator.gpu)return 'API indisponível';
  const adapter=await navigator.gpu.requestAdapter();
  if(!adapter)return 'Adaptador indisponível';
  const dev=await adapter.requestDevice();
  try{
    const pipeline=await dev.createComputePipelineAsync({layout:'auto',compute:{entryPoint:'main',
      module:dev.createShaderModule({code:'@group(0) @binding(0) var<storage,read_write> n:u32; @compute @workgroup_size(1) fn main(){n=6u*7u;}'})}});
    const out=dev.createBuffer({size:4,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});
    const result=dev.createBuffer({size:4,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
    const encoder=dev.createCommandEncoder(),pass=encoder.beginComputePass();
    pass.setPipeline(pipeline);pass.setBindGroup(0,dev.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:out}}]}));
    pass.dispatchWorkgroups(1);pass.end();encoder.copyBufferToBuffer(out,0,result,0,4);dev.queue.submit([encoder.finish()]);
    await result.mapAsync(GPUMapMode.READ);
    return String(new Uint32Array(result.getMappedRange())[0]);
  }finally{dev.destroy();}
}

for (const [id,run] of Object.entries({image,audio,gl,gpu})) {
  const button=$(id),output=document.querySelector('output[for="'+id+'"]');
  button.onclick=async()=>{
    button.disabled=true;
    try{output.textContent=await run();}
    catch(e){output.textContent=e instanceof DOMException?e.name:e.message;}
    finally{button.disabled=false;}
  };
}
