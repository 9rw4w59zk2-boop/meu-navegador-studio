import { resolveGraphicsPreset } from './gpu-capabilities';
import {genericGraphicsLabels, type IdentitySettings } from './identity';
import type { Fields, Reading, Report, Value } from './inspector';

function fields(value: Value | undefined): Fields | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined;
}
/** Report only the presence of optional developer metadata, not its contents. */
export function optionalGpuDiagnosticState(info: object): 'present' | 'empty' | 'unavailable' {
  const record = info as Record<string, unknown>;
  let observed = false, incomplete = false;
  for (const key of ['driver','backend','type','powerPreference','d3dShaderModel','vkDriverVersion','memoryHeaps']) {
    try {
      if (!(key in record)) continue;
      const value = record[key];
      observed = true;
      if (typeof value === 'string' && value !== '' ||
          typeof value === 'number' && Number.isFinite(value) ||
          Array.isArray(value) && value.length > 0) return 'present';
      if (value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && value.length === 0)) incomplete = true;
    } catch { incomplete = true; }
  }
  return observed && !incomplete ? 'empty' : 'unavailable';
}
function webgl(reading: Reading, key: string) {
  if (reading.status === 'error') return 'Erro de coleta';
  const context = fields(reading.values[key]);
  if (!context) return 'Contexto indisponível';
  if (context.debugRendererInfo === false && context.unmaskedRenderer === null && context.unmaskedVendor === null)
    return 'Extensão de identificação indisponível';
  return context.debugRendererInfo === true ? 'Extensão de identificação disponível' : 'Medição incompleta';
}
export function graphicsComparison(settings: IdentitySettings, report: Report, graphicsAtStartup = resolveGraphicsPreset(settings.graphicsPreset)) {
  const compatible=settings.mode==='manual' && settings.graphics==='compatible';
  const reduced = compatible || (settings.mode === 'manual' && settings.graphics === 'reduced');
  const gl = report.categories.webgl, gpu = report.categories.webgpu;
  const blocked = settings.mode === 'manual' && !!settings.restrictions?.includes('webgpu');
  function webgpu() {
    if (blocked) {
      if (typeof gpu.values.maxTextureDimension2D === 'number' || gpu.values.adapterInfoAvailable === true)
        return 'Divergência observada: adaptador disponível apesar do bloqueio solicitado';
      if (gpu.status === 'unavailable' && gpu.values.api === true)
        return 'Nenhum adaptador retornado · compatível com o bloqueio, causa não comprovada';
      if (gpu.status === 'error') return 'Erro de coleta';
      return 'Bloqueio não verificado';
    }
    if (gpu.status === 'unavailable') return 'WebGPU ou adaptador indisponível';
    if (gpu.status === 'error') return 'Erro de coleta';
    const adapter = gpu.values, device = fields(adapter.deviceInfo);
    const keys = ['vendor','architecture','device','description'];
    // A positive disclosure is evidence even when requesting a device failed.
    if (reduced && [adapter, device].some(info => info?.developerDiagnostics === 'present' || keys.some(k =>
      typeof info?.[k] === 'string' && info[k] !== ''))) return 'Divergência observada';
    if (gpu.status === 'partial') return gpu.note ?? 'Medição incompleta';
    if (!adapter.adapterInfoAvailable || !device) return 'Interface de identificação indisponível';
    if (!reduced) return 'Automático · identificação medida';
    if (keys.some(k => typeof adapter[k] !== 'string' || typeof device[k] !== 'string')) return 'Medição incompleta';
    return adapter.developerDiagnostics === 'empty' && device.developerDiagnostics === 'empty'
      ? 'Redução observada · diagnóstico adicional sem dados'
      : 'Redução observada · diagnóstico adicional não verificado';
  }
  const maskRequested=settings.mode==='manual' && !!settings.maskWebgl;
  const metadata=['webgl','webgl2'].map(key=>{
    const v=fields(gl.values[key]);
    const failed=gl.status==='error';
    const vendor=typeof v?.vendor==='string'?v.vendor:null;
    const renderer=typeof v?.renderer==='string'?v.renderer:null;
    const measured=vendor!==null && renderer!==null;
    const labels=compatible?genericGraphicsLabels:settings.mode==='manual'?settings.webglLabels:undefined;
    const unmaskedVendor=typeof v?.unmaskedVendor==='string'?v.unmaskedVendor:null;
    const unmaskedRenderer=typeof v?.unmaskedRenderer==='string'?v.unmaskedRenderer:null;
    if(labels) return {api:key,requested:compatible?'Identificadores genéricos':'Rótulos declarados',vendor,renderer,unmaskedVendor,unmaskedRenderer,
      result: ([['vendor',vendor],['renderer',renderer],['unmaskedVendor',unmaskedVendor],['unmaskedRenderer',unmaskedRenderer]] as const)
        .some(([key,value])=>value!==null && value!==labels[key]) ? 'Divergente' :
        failed?'Erro de coleta':!measured || v?.debugRendererInfo!==true || unmaskedVendor===null || unmaskedRenderer===null
          ? 'Não medido':'Quatro rótulos confirmados'};
    if(settings.mode==='manual' && settings.nativeWebglInfo)
      return {api:key,requested:'Identificadores reais',vendor,renderer,unmaskedVendor,unmaskedRenderer,
        result:failed?'Erro de coleta':!measured?'Não medido':v?.debugRendererInfo===true && unmaskedVendor && unmaskedRenderer?'Identificadores disponíveis':'Identificação indisponível'};
    return {api:key,requested:maskRequested?'Mask':'Off',vendor,renderer,unmaskedVendor,unmaskedRenderer,
      result:failed?'Erro de coleta':maskRequested
        ? (vendor!==null && vendor!=='' || renderer!==null && renderer!=='' || v?.debugRendererInfo===true ||
           (unmaskedVendor!==null && unmaskedVendor!=='') || (unmaskedRenderer!==null && unmaskedRenderer!==''))
          ? 'Divergente'
          : measured && v?.debugRendererInfo===false && v.unmaskedVendor===null && v.unmaskedRenderer===null
            ? 'Redução observada':'Não medido'
        : !measured?'Não medido':'Valores nativos observados'};
  });
  const { catalog: entry, ...reference } = graphicsAtStartup;
  const expected = entry?.maxTextureDimension2D ?? null;
  const webglTextureSizes = (['webgl', 'webgl2'] as const).map(api => {
    const limit = fields(gl.values[api])?.maxTextureSize;
    return { api, expected:entry?.webglLimits[api] ?? null,
      observed:gl.status !== 'error' && gl.status !== 'unavailable' && typeof limit === 'number' ? limit : null };
  });
  const observed = gpu.status !== 'error' && gpu.status !== 'unavailable' && typeof gpu.values.maxTextureDimension2D === 'number'
    ? gpu.values.maxTextureDimension2D : null;
  return {graphicsAtStartup, reference, referenceKind:entry?.kind ?? null, webglTextureSizes, textureDimension2D: { expected, observed }, metadata,configured: compatible?'Reduzido compatível':reduced ? 'Reduzido' : 'Automático', webgl: webgl(gl,'webgl'), webgl2: webgl(gl,'webgl2'), webgpu: webgpu()};
}
