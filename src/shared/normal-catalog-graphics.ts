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
 * Privacy160DeclaredWebGL. WebGPU Real/Reduzido/Bloquear remains under the
 * explicit identity preference, never rewritten by the catalog. */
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
  // 'compatible' cannot coexist with declared labels. Do not silently override
  // a user-selected policy; ask for an explicit choice instead.
  if(identity.graphics==='compatible')
    throw Error('WebGPU/Gráficos compatível não pode ser combinado com rótulos WebGL do catálogo. Ajuste a política antes de criar o perfil.');
  return validateIdentity({
    ...identity,
    graphics:identity.graphics,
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
      ? 'WebGL apresenta rótulos do catálogo e WebGPU Real apresenta o adaptador nativo. Podem ser GPUs diferentes em sistemas multi-GPU; esta divergência é informativa e não altera a opção escolhida. Se desejar reduzir a divulgação, selecione WebGPU Reduzido manualmente.'
      : webgpuPolicy==='blocked'
        ? 'WebGL com rótulos declarados; WebGPU bloqueado (WebGPUService). Sem exposição de adapter.info.'
        : 'WebGL com rótulos declarados; WebGPU Reduzido (identidade do adaptador limitada, limites/recursos reais preservados).',
  };
}
