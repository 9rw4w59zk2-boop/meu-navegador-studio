import {validateIdentity,type IdentitySettings,type WebGLLabels} from './identity';
import type {CatalogGraphics} from './fingerprint-pool';

/** Read only catalog-provided unmasked labels. Never mutate the historical record
 * or imply the physical GPU, WebGPU limits, shader capabilities or Canvas pixels
 * have changed. Chromium160 applies this via native Privacy160DeclaredWebGL. */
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
  return validateIdentity({...identity,graphics:undefined,nativeWebglInfo:undefined,
    localWebgl:undefined,maskWebgl:true,webglLabels:labels,
    noise:noise?.length?noise:undefined,
    fineNoise:fineNoise?.length?fineNoise:undefined});
}
