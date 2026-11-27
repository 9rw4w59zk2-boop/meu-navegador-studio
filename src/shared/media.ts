export const mediaKinds = ['camera','microphone'] as const;
export type MediaKind = typeof mediaKinds[number];
export type MediaPolicy = Record<MediaKind,'ask'|'block'>;
export const nativeMedia:MediaPolicy={camera:'ask',microphone:'ask'};
export function mediaPolicy(value:unknown):MediaPolicy {
  if (!value || typeof value!=='object' || Object.keys(value).length!==2)
    throw Error('Permissões de mídia inválidas.');
  const {camera,microphone}=value as Record<string,unknown>;
  if ((camera!=='ask' && camera!=='block') || (microphone!=='ask' && microphone!=='block'))
    throw Error('Escolha Perguntar ou Bloquear para cada dispositivo.');
  return {camera,microphone};
}
