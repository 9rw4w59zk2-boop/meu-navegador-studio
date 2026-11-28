import type {Page} from 'playwright-core';
import type {IdentitySettings} from '../shared/identity';

export type WebGLNativeProbe={webgl:{extension:boolean;vendor:string|null;renderer:string|null;unmaskedVendor:string|null;unmaskedRenderer:string|null}|null;
  webgl2:{extension:boolean;vendor:string|null;renderer:string|null;unmaskedVendor:string|null;unmaskedRenderer:string|null}|null};
export function verifyDeclaredWebGL(requested:IdentitySettings,reading:WebGLNativeProbe):string[]{
  if(requested.mode!=='manual'||!requested.webglLabels)return [];
  const expected=requested.webglLabels,problems:string[]=[];
  for(const type of ['webgl','webgl2'] as const){
    const row=reading[type];
    if(type==='webgl2' && requested.restrictions?.includes('webgl2')){
      if(row)problems.push('webgl2: contexto disponível apesar do bloqueio solicitado');
      continue;
    }
    if(!row){problems.push(type+': contexto indisponível');continue;}
    if(!row.extension){problems.push(type+': WEBGL_debug_renderer_info indisponível');continue;}
    for(const key of ['vendor','renderer','unmaskedVendor','unmaskedRenderer'] as const)
      if(row[key]!==expected[key])problems.push(type+': '+key+' divergente');
  }
  return problems;
}
/** Read on the browser's existing blank page, without CDP page spoofing. */
export async function probeDeclaredWebGL(page:Page):Promise<WebGLNativeProbe>{
  return page.evaluate(()=>{
    const read=(type:'webgl'|'webgl2')=>{
      const gl=document.createElement('canvas').getContext(type) as WebGLRenderingContext|WebGL2RenderingContext|null;
      if(!gl)return null;
      const ext=gl.getExtension('WEBGL_debug_renderer_info');
      const str=(v:unknown)=>typeof v==='string'?v:null;
      const data={extension:!!ext,vendor:str(gl.getParameter(gl.VENDOR)),
        renderer:str(gl.getParameter(gl.RENDERER)),
        unmaskedVendor:ext?str(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL)):null,
        unmaskedRenderer:ext?str(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)):null};
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return data;
    };
    return {webgl:read('webgl'),webgl2:read('webgl2')};
  });
}

export async function diagnoseDeclaredWebGL(settings:IdentitySettings,read:()=>Promise<WebGLNativeProbe>,timeoutMs=5000):Promise<string[]>{
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    return await Promise.race([
      read().then(reading=>verifyDeclaredWebGL(settings,reading)),
      new Promise<string[]>(resolve=>{timer=setTimeout(()=>resolve(['medição expirou']),timeoutMs);})
    ]);
  }catch{return ['leitura indisponível'];}
  finally{clearTimeout(timer);}
}
