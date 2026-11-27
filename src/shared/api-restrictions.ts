export const restrictionLabels = {
  canvasReadback: 'Restringir leitura 2D e exportação de Canvas e OffscreenCanvas',
  offlineAudio: 'Bloquear renderização de áudio offline',
  webgl2: 'Desativar WebGL 2 em documentos e workers',
  webgpu: 'Desativar adaptadores WebGPU'
} as const;
export type ApiRestriction = keyof typeof restrictionLabels;
export const restrictionKeys = Object.keys(restrictionLabels) as ApiRestriction[];

export function readRestrictions(value: unknown): ApiRestriction[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some(k => typeof k !== 'string' || !Object.hasOwn(restrictionLabels,k)) ||
      new Set(value).size !== value.length) throw new Error('Restrição de API inválida.');
  return restrictionKeys.filter(key => value.includes(key));
}
