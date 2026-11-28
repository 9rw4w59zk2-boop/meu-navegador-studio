import {validateIdentity,type IdentitySettings,type WebGLLabels} from './identity';
import type {CatalogGraphics} from './fingerprint-pool';

export type CatalogGraphicsConsistency={
  declaredWebgl:WebGLLabels;
  webgpuPolicy:'real'|'reduced'|'blocked';
  /** True when WebGL strings are declared while WebGPU would still expose host adapter.info. */
  contradictory:boolean;
  diagnosis:string;
};

/** Read only catalog-provided unmasked labels. Never mutate the historical record
 * or invent WebGPU adapters / capabilities. Chromium160 applies WebGL strings via
 * Privacy160DeclaredWebGL. WebGPU identity is reduced with Privacy160ReduceGraphicsInfo
 * (limits/features stay real) so declared WebGL does not sit next to a full host GPU. */
export function applyNormalCatalogGraphics(identity:IdentitySettings,graphics:CatalogGraphics|undefined):IdentitySettings {
  if(!graphics)throw Error('Fingerprint ampliada sem metadados WebGL.');
  if(identity.mode!=='manual')throw Error('A fingerprint de teste exige identidade manual.');
  const labels:WebGLLabels={
    vendor:'WebKit',renderer:'WebKit WebGL',
    unmaskedVendor:graphics.unmaskedVendor,
    unmaskedRenderer:graphics.unmaskedRenderer
  };
  // The approved Normal reference uses WebGL Image Off. Advanced reinforced
  // presets often turn on webglExport Noise. It is not part of the Dolphin
  // reference, and must not override the selected native WebGL metadata.
  // Keep Canvas and Audio independently configured.
  const noise=identity.noise?.filter(item=>item!=='webglExport');
  const fineNoise=identity.fineNoise?.filter(item=>item!=='webglExport');
  const webgpuBlocked=!!identity.restrictions?.includes('webgpu');
  // compatible + webglLabels is rejected by validateIdentity. Declared labels
  // previously cleared graphics to undefined → WebGPU "Real" (host NVIDIA Ampere
  // while WebGL showed catalog AMD/Intel). That was the integration inconsistency.
  const graphicsPolicy=webgpuBlocked?undefined:'reduced' as const;
  return validateIdentity({
    ...identity,
    graphics:graphicsPolicy,
    nativeWebglInfo:undefined,
    localWebgl:undefined,
    maskWebgl:true,
    webglLabels:labels,
    noise:noise?.length?noise:undefined,
    fineNoise:fineNoise?.length?fineNoise:undefined,
  });
}

/** Explicit diagnosis for QA reports — does not rewrite fingerprint records. */
export function diagnoseCatalogGraphicsConsistency(identity:IdentitySettings):CatalogGraphicsConsistency|null {
  if(identity.mode!=='manual'||!identity.webglLabels)return null;
  const webgpuBlocked=!!identity.restrictions?.includes('webgpu');
  const webgpuPolicy=webgpuBlocked?'blocked':identity.graphics?'reduced':'real';
  const contradictory=webgpuPolicy==='real';
  return {
    declaredWebgl:{...identity.webglLabels},
    webgpuPolicy,
    contradictory,
    diagnosis:contradictory
      ? 'WebGL declara rótulos do catálogo enquanto WebGPU permanece Real (adapter.info do motor/host). Em PCs multi-GPU isso é esperado do hardware, mas a política do Studio fica contraditória. Use WebGPU Reduzido (Privacy160ReduceGraphicsInfo) ou Bloquear — sem inventar adaptadores.'
      : webgpuPolicy==='blocked'
        ? 'WebGL com rótulos declarados; WebGPU bloqueado (WebGPUService). Sem exposição de adapter.info.'
        : 'WebGL com rótulos declarados; WebGPU Reduzido (identidade do adaptador limitada, limites/recursos reais preservados).',
  };
}
