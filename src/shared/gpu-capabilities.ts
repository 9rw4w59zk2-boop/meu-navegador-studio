// A preset identifies a comparison in the Inspector, independently of runtime GPU policies.
type AdapterClass = 'dedicada' | 'integrada' | 'não registrada';
type TextureLimits = { webgl: number | null; webgl2: number | null };

interface ReferenceBase {
  id: string;
  label: string;
  adapterClass: AdapterClass;
  source: string;
  webglLimits: TextureLimits;
  maxTextureDimension2D: number | null;
}

interface MeasuredReference extends ReferenceBase {
  kind: 'measured';
  engine: string;
  chromium: string;
  system: string;
  measuredOn: string;
  configuration: string;
  backend: string | null;
  features: readonly string[] | null;
  computeResult: number | null;
  rgba8unorm: readonly number[] | null;
}

interface ComparisonTarget extends ReferenceBase {
  kind: 'target';
}

const measuredFeatures = [
    "bgra8unorm-storage",
    "clip-distances",
    "core-features-and-limits",
    "depth-clip-control",
    "depth32float-stencil8",
    "dual-source-blending",
    "float32-blendable",
    "float32-filterable",
    "indirect-first-instance",
    "primitive-index",
    "rg11b10ufloat-renderable",
    "shader-f16",
    "subgroups",
    "texture-component-swizzle",
    "texture-compression-bc",
    "texture-compression-bc-sliced-3d",
    "texture-formats-tier1",
    "texture-formats-tier2",
    "timestamp-query",
  ] as const;

const privacy160 = { engine:'Privacy160', chromium:'160.0.8176.0', system:'Windows x64' } as const;

// Each named model has a project-defined workload size. It is a comparison target,
// not a specification of the hardware, driver or browser on any particular machine.
function comparisonTarget<const Id extends string>(id: Id, model: string, adapterClass: 'dedicada' | 'integrada', textureSize: number) {
  return {
    id, kind:'target', label:model + ' · alvo de comparação', adapterClass,
    source:'Catálogo do projeto · carga de referência de textura 2D',
    webglLimits:{webgl:textureSize,webgl2:textureSize}, maxTextureDimension2D:textureSize
  } as const satisfies ComparisonTarget;
}

export const gpuCapabilityReferences = [
  {
    ...privacy160, id:'privacy160-win-x64-20261124', kind:'measured', engine:'Privacy160-normal',
    label:'Windows x64 · Chromium 160 · 24/11/2026', adapterClass:'não registrada',
    measuredOn:'2026-11-24', backend:null, configuration:'Padrão e redução de identificadores',
    source:'evidencias/revisao-integridade-nativa/observacoes.json e consolidacao.json',
    webglLimits:{webgl:null,webgl2:null}, maxTextureDimension2D:16384,
    computeResult:42, rgba8unorm:[0,255,0,255], features:measuredFeatures
  },
  {
    ...privacy160, id:'rtx3070-angle-d3d11-20261123', kind:'measured',
    label:'GeForce RTX 3070 · ANGLE/D3D11', adapterClass:'dedicada', backend:'ANGLE_D3D11', configuration:'Seleção automática de backend',
    measuredOn:'2026-11-23', source:'evidencias/fingerprint-2026-11-23.json · angle[0]',
    webglLimits:{webgl:16384,webgl2:16384}, maxTextureDimension2D:16384,
    computeResult:42, rgba8unorm:null, features:measuredFeatures
  },
  {
    ...privacy160, id:'rtx3070-angle-opengl-20261123', kind:'measured',
    label:'GeForce RTX 3070 · ANGLE/OpenGL', adapterClass:'dedicada', backend:'ANGLE_OPENGL', configuration:'Backend OpenGL solicitado',
    measuredOn:'2026-11-23', source:'evidencias/fingerprint-2026-11-23.json · angle[1]',
    webglLimits:{webgl:32768,webgl2:32768}, maxTextureDimension2D:null,
    computeResult:null, rgba8unorm:null, features:null
  },
  comparisonTarget('nvidia-rtx3060-v1', 'NVIDIA GeForce RTX 3060', 'dedicada', 8192),
  comparisonTarget('nvidia-rtx2080-v1', 'NVIDIA GeForce RTX 2080', 'dedicada', 8192),
  comparisonTarget('nvidia-gtx1080ti-v1', 'NVIDIA GeForce GTX 1080 Ti', 'dedicada', 4096),
  comparisonTarget('amd-rx580-v1', 'AMD Radeon RX 580', 'dedicada', 4096),
  comparisonTarget('intel-uhd630-v1', 'Intel UHD Graphics 630', 'integrada', 2048)
] as const satisfies readonly (MeasuredReference | ComparisonTarget)[];

export type GraphicsPresetId = typeof gpuCapabilityReferences[number]['id'];
export type GraphicsPreset = { mode: 'manual' | 'automatic'; id: GraphicsPresetId };

// A missing preset means the Inspector uses the actual device.
export function validateGraphicsPreset(input: unknown): GraphicsPreset | undefined {
  if (input === undefined) return undefined;
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Referência gráfica inválida.');
  const data = input as Record<string, unknown>;
  const entry = gpuCapabilityReferences.find(ref => ref.id === data.id);
  if (!entry || (data.mode !== 'manual' && data.mode !== 'automatic') || Object.keys(data).length !== 2)
    throw Error('Referência gráfica inválida.');
  return { mode: data.mode, id: entry.id };
}

export function chooseGraphicsPreset(sample: number = Math.random()): GraphicsPreset {
  if (!Number.isFinite(sample) || sample < 0 || sample >= 1) throw Error('Amostra de seleção gráfica inválida.');
  const index = Math.floor(sample * gpuCapabilityReferences.length);
  return { mode: 'automatic', id: gpuCapabilityReferences[index].id };
}

// Resolve the saved ID once for a launch. Catalog values describe a measured
// reference or a comparison target; neither supplies native device readings.
export function resolveGraphicsPreset(preset?: GraphicsPreset) {
  if (!preset) return {mode:'real', id:null, label:'Dispositivo real', catalog:null} as const;
  const catalog = gpuCapabilityReferences.find(ref => ref.id === preset.id);
  if (!catalog) throw Error('Referência gráfica inválida.');
  return {mode:preset.mode, id:catalog.id, label:catalog.label, catalog} as const;
}

export type ResolvedGraphicsPreset = ReturnType<typeof resolveGraphicsPreset>;
