/** Predefinições editáveis de privacidade para a criação de perfis do modo Avançado.
 * Os valores representam exclusivamente recursos implementados pelo Chromium 160.
 */
import { validateIdentity, type IdentitySettings } from '../identity'

export interface AjustesPrivacidade {
  canvas: 'noise' | 'off' | 'block'
  audio: 'noise' | 'off' | 'block'
  webglImage: 'noise' | 'off'
  webglMetadata: 'mask' | 'off'
  fontes: 'on' | 'off'
  graficos: 'on' | 'off'
  hardware: 'on' | 'off'
}

export interface PredefinicaoPrivacidade {
  id: string
  nome: string
  ajustes: AjustesPrivacidade
}

export const AJUSTES_REFORCADOS: Readonly<AjustesPrivacidade> = Object.freeze({
  canvas: 'noise', audio: 'noise', webglImage: 'noise', webglMetadata: 'off',
  fontes: 'on', graficos: 'on', hardware: 'off'
})
export const AJUSTES_DESLIGADOS: Readonly<AjustesPrivacidade> = Object.freeze({
  canvas: 'off', audio: 'off', webglImage: 'off', webglMetadata: 'off',
  fontes: 'off', graficos: 'off', hardware: 'off'
})

const OPÇÕES: { [K in keyof AjustesPrivacidade]: readonly AjustesPrivacidade[K][] } = {
  canvas: ['noise', 'off', 'block'],
  audio: ['noise', 'off', 'block'],
  webglImage: ['noise', 'off'],
  webglMetadata: ['mask', 'off'],
  fontes: ['on', 'off'],
  graficos: ['on', 'off'],
  hardware: ['on', 'off']
}

export function validarAjustesPrivacidade(entrada: unknown): AjustesPrivacidade {
  if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada))
    throw new Error('Defina os controles de privacidade da predefinição.')
  const dados = entrada as Record<string, unknown>
  if (Object.keys(dados).length !== Object.keys(OPÇÕES).length ||
      Object.entries(OPÇÕES).some(([chave, valores]) => !valores.includes(dados[chave] as never)))
    throw new Error('Predefinição de privacidade possui opções inválidas ou incompletas.')
  return { ...entrada } as AjustesPrivacidade
}

export function validarPredefinicoesPrivacidade(entrada: unknown): PredefinicaoPrivacidade[] {
  if (!Array.isArray(entrada) || entrada.length > 20) throw new Error('Salve no máximo 20 predefinições.')
  const ids = new Set<string>()
  const nomes = new Set<string>()
  return entrada.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item) ||
        Object.keys(item).some(chave => !['id', 'nome', 'ajustes'].includes(chave)))
      throw new Error('Predefinição de privacidade inválida.')
    const { id, nome, ajustes } = item as Record<string, unknown>
    if (typeof id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id) ||
        typeof nome !== 'string' || !nome.trim() || nome.length > 80)
      throw new Error('Informe um nome válido para a predefinição.')
    const chave = nome.trim().toLocaleLowerCase('pt-BR')
    if (ids.has(id) || nomes.has(chave)) throw new Error('Já existe uma predefinição com esse nome ou identificador.')
    ids.add(id); nomes.add(chave)
    return { id, nome: nome.trim(), ajustes: validarAjustesPrivacidade(ajustes) }
  })
}

/** Aplica controles escolhidos ao motor real, sem prometer recursos que ele não oferece. */
export function identidadeDaPredefinicao(entrada: AjustesPrivacidade, comProxy: boolean): IdentitySettings {
  const ajustes = validarAjustesPrivacidade(entrada)
  // Todos os controles em Off equivalem ao padrão nativo quando não há proxy.
  // O validador rejeita um modo manual sem nenhuma preferência ativa.
  if (!comProxy && Object.entries(ajustes).every(([, valor]) => valor === 'off'))
    return validateIdentity({ version: 1, mode: 'automatic' })
  const noise: ('canvas' | 'audio' | 'webglExport')[] = []
  const restrictions: ('canvasReadback' | 'offlineAudio')[] = []
  if (ajustes.canvas === 'noise') noise.push('canvas')
  if (ajustes.canvas === 'block') restrictions.push('canvasReadback')
  if (ajustes.audio === 'noise') noise.push('audio')
  if (ajustes.audio === 'block') restrictions.push('offlineAudio')
  if (ajustes.webglImage === 'noise') noise.push('webglExport')
  const individualNoise: ('canvas' | 'audio')[] = []
  if (noise.includes('canvas')) individualNoise.push('canvas')
  if (noise.includes('audio')) individualNoise.push('audio')
  return validateIdentity({
    version: 1, mode: 'manual', languages: [], referenceTimeZone: null,
    webRTC: comProxy ? 'proxyOnly' : 'inherit',
    ...(noise.length ? { noise } : {}),
    ...(restrictions.length ? { restrictions } : {}),
    ...(individualNoise.length ? { individualNoise } : {}),
    ...(ajustes.webglMetadata === 'mask' ? { maskWebgl: true } : {}),
    ...(ajustes.fontes === 'on' ? { fonts: 'reduced' } : {}),
    ...(ajustes.graficos === 'on' ? { graphics: 'reduced' } : {}),
    ...(ajustes.hardware === 'on' ? { hardware: 'restricted' } : {})
  })
}
