/** Predefinições editáveis de privacidade para a criação de perfis do modo Avançado.
 * Os valores representam exclusivamente recursos implementados pelo Chromium 160.
 */
import { mediaPolicy, type MediaPolicy } from '../media'
import { assertRouteCompatible, validateIdentity, type FallbackFamily, type OptionalFontFamily, type IdentitySettings } from '../identity'

import {validateProtectedPorts} from '../port-protection'
import {validateRtcRelay, type RtcRelay} from '../rtc-relay'

interface ControlesAdicionais {
  portasProtegidas?:number[]
  rtcRelay?: RtcRelay
  enderecoMac?:string
  nomeDispositivo?:string
  cpu?: number
  memoria?: number
  janela?: string
  idiomas?: string[]
  fuso?: string
  fonteSans?: FallbackFamily
  fontesExtras?: OptionalFontFamily[]
  cameras?: number
  audioEntradas?: number
  audioSaidas?: number
}
export interface AjustesPrivacidade extends ControlesAdicionais {
  identidadeNormal?: IdentitySettings
  midiaNormal?: MediaPolicy
  clientRects: 'noise' | 'off'
  canvas: 'noise' | 'off' | 'block'
  audio: 'noise' | 'off' | 'block'
  webglImage: 'noise' | 'off'
  webglMetadata: 'mask' | 'off'
  fontes: 'on' | 'off'
  graficos: 'on' | 'off' | 'block'
  dnt: 'off' | 'send'
  cookiesTerceiros: 'off' | 'block'
  redeLocal: 'off' | 'block'
  rtc: 'altered' | 'route' | 'default' | 'blocked' | 'proxyOnly' | 'disable_non_proxied_udp' | 'default_public_interface_only' | 'default_public_and_private_interfaces'
  localizacao: 'native' | 'ask' | 'block'
  hardware: 'on' | 'off'
}

export interface PredefinicaoPrivacidade {
  id: string
  nome: string
  ajustes: AjustesPrivacidade
}

export const AJUSTES_REFORCADOS: Readonly<AjustesPrivacidade> = Object.freeze({
  clientRects:'off', canvas: 'noise', audio: 'noise', webglImage: 'noise', webglMetadata: 'off',
  fontes: 'on', graficos: 'on', hardware: 'off', dnt:'off', cookiesTerceiros:'off', redeLocal: 'off', rtc: 'route', localizacao: 'native'
})
/** Opt-in QA reference based on the manually configured Normal privacy switches.
 * Fingerprint catalog selection is independent and remains active.
 */
export const AJUSTES_REFERENCIA_NORMAL: Readonly<AjustesPrivacidade> = Object.freeze({
  clientRects:'off', canvas:'noise', audio:'noise', webglImage:'off', webglMetadata:'mask',
  fontes:'off', graficos:'off', hardware:'off', dnt:'off', cookiesTerceiros:'off',
  redeLocal:'off', rtc:'altered', localizacao:'native'
})

export const AJUSTES_DESLIGADOS: Readonly<AjustesPrivacidade> = Object.freeze({
  clientRects:'off', canvas: 'off', audio: 'off', webglImage: 'off', webglMetadata: 'off',
  fontes: 'off', graficos: 'off', hardware: 'off', dnt:'off', cookiesTerceiros:'off', redeLocal: 'off', rtc: 'route', localizacao: 'native'
})

const OPÇÕES: { [K in Exclude<keyof AjustesPrivacidade, 'identidadeNormal' | 'midiaNormal' | keyof ControlesAdicionais>]: readonly AjustesPrivacidade[K][] } = {
  clientRects: ['noise', 'off'],
  canvas: ['noise', 'off', 'block'],
  audio: ['noise', 'off', 'block'],
  webglImage: ['noise', 'off'],
  webglMetadata: ['mask', 'off'],
  fontes: ['on', 'off'],
  graficos: ['on', 'off', 'block'],
  dnt:['off','send'], cookiesTerceiros:['off','block'],
  redeLocal: ['off','block'],
  rtc: ['altered','route', 'default', 'blocked', 'proxyOnly', 'disable_non_proxied_udp', 'default_public_interface_only', 'default_public_and_private_interfaces'],
  localizacao: ['native', 'ask', 'block'],
  hardware: ['on', 'off']
}

export function validarAjustesPrivacidade(entrada: unknown): AjustesPrivacidade {
  if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada))
    throw new Error('Defina os controles de privacidade da predefinição.')
  const { identidadeNormal, midiaNormal, ...dados }: Record<string, unknown> = { clientRects:'off', dnt:'off', cookiesTerceiros:'off', redeLocal: 'off', rtc: 'route', localizacao: 'native', ...entrada }
  const adicionais = ['portasProtegidas','rtcRelay','enderecoMac','nomeDispositivo','cpu','memoria','janela','idiomas','fuso','fonteSans','fontesExtras','cameras','audioEntradas','audioSaidas']
  if (Object.keys(dados).some(key => !Object.hasOwn(OPÇÕES,key) && !adicionais.includes(key)) ||
      Object.entries(OPÇÕES).some(([chave, valores]) => !valores.includes(dados[chave] as never)))
    throw new Error('Predefinição de privacidade possui opções inválidas ou incompletas.')
  if (dados.portasProtegidas !== undefined) dados.portasProtegidas=validateProtectedPorts(dados.portasProtegidas)
  if (dados.rtcRelay !== undefined) dados.rtcRelay=validateRtcRelay(dados.rtcRelay)
  const base = dados as unknown as AjustesPrivacidade
  converterControles(base, base.rtc === 'proxyOnly')
  if (identidadeNormal === undefined) {
    if (midiaNormal !== undefined) throw Error('As permissões copiadas exigem uma identidade de origem.')
    return base
  }
  return { ...base, identidadeNormal: validateIdentity(identidadeNormal), ...(midiaNormal === undefined ? {} : {midiaNormal:mediaPolicy(midiaNormal)}) }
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
  if (ajustes.identidadeNormal) {
    assertRouteCompatible(ajustes.identidadeNormal, comProxy)
    return ajustes.identidadeNormal
  }
  const identity=converterControles(ajustes, comProxy)
  assertRouteCompatible(identity,comProxy)
  return identity
}

function converterControles(ajustes:AjustesPrivacidade, comProxy:boolean): IdentitySettings {
  // Todos os controles em Off equivalem ao padrão nativo quando não há proxy.
  // O validador rejeita um modo manual sem nenhuma preferência ativa.
  if (comProxy && ['default','default_public_interface_only','default_public_and_private_interfaces'].includes(ajustes.rtc))
    throw new Error('Esta política WebRTC exige uma rota sem proxy.')
  if (!comProxy && ajustes.rtc === 'proxyOnly') throw new Error('WebRTC Somente proxy exige uma rota configurada.')
  if (!comProxy && Object.entries(ajustes).every(([key, value]) => value === undefined || value === AJUSTES_DESLIGADOS[key as keyof AjustesPrivacidade]))
    return validateIdentity({ version: 1, mode: 'automatic' })
  const noise: ('canvas' | 'audio' | 'webglExport')[] = []
  const restrictions: ('canvasReadback' | 'offlineAudio' | 'webgpu')[] = []
  if (ajustes.graficos === 'block') restrictions.push('webgpu')
  if (ajustes.canvas === 'noise') noise.push('canvas')
  if (ajustes.canvas === 'block') restrictions.push('canvasReadback')
  if (ajustes.audio === 'noise') noise.push('audio')
  if (ajustes.audio === 'block') restrictions.push('offlineAudio')
  if (ajustes.webglImage === 'noise') noise.push('webglExport')
  const individualNoise: ('canvas' | 'audio')[] = []
  if (noise.includes('canvas')) individualNoise.push('canvas')
  if (noise.includes('audio')) individualNoise.push('audio')
  if (ajustes.fontesExtras !== undefined && !Array.isArray(ajustes.fontesExtras)) throw Error('Lista de fontes inválida.')
  if (ajustes.fontesExtras?.length && ajustes.fontes !== 'on') throw Error('Ative fontes reduzidas para escolher famílias adicionais.')
  const syntheticMedia = ajustes.cameras !== undefined || ajustes.audioEntradas !== undefined || ajustes.audioSaidas !== undefined
  const hardware = ajustes.cpu !== undefined || ajustes.memoria !== undefined
    ? {cpu:ajustes.cpu ?? (ajustes.hardware === 'on' ? 2 : null),memory:ajustes.memoria ?? (ajustes.hardware === 'on' ? 2 : null)}
    : ajustes.hardware === 'on' ? 'restricted' : undefined
  return validateIdentity({
    version: 1, mode: 'manual', languages: ajustes.idiomas ?? [], referenceTimeZone: ajustes.fuso ?? null,
    ...(ajustes.janela !== undefined ? {display:{size:ajustes.janela,scale:null,screen:'monitor'}} : {}),
    ...(ajustes.fonteSans !== undefined ? {sansFamily:ajustes.fonteSans} : {}),
    ...(ajustes.fontesExtras?.length ? {extraFonts:ajustes.fontesExtras} : {}),
    ...(syntheticMedia ? {virtualCameras:ajustes.cameras ?? 0,virtualAudio:{inputs:ajustes.audioEntradas??3,outputs:ajustes.audioSaidas??3}} : {}),

    ...(ajustes.portasProtegidas ? {protectedPorts:ajustes.portasProtegidas} : {}),
    ...(ajustes.clientRects==='noise' ? {clientRectsNoise:true} : {}),
    ...(ajustes.rtcRelay ? {rtcRelay:ajustes.rtcRelay} : {}),
    ...(ajustes.enderecoMac ? {macAddress:ajustes.enderecoMac} : {}),
    ...(ajustes.nomeDispositivo ? {deviceName:ajustes.nomeDispositivo} : {}),
    webRTC: ajustes.rtc === 'route' ? (comProxy ? 'proxyOnly' : 'inherit') : ajustes.rtc,
    ...(ajustes.dnt==='send'?{dnt:true}:{}),
    ...(ajustes.cookiesTerceiros==='block'?{blockThirdPartyCookies:true}:{}),
    ...(ajustes.redeLocal === 'block' ? {blockLocalNetwork:true} : {}),
    ...(ajustes.localizacao !== 'native' ? { geolocation: ajustes.localizacao } : {}),
    ...(noise.length ? { noise } : {}),
    ...(restrictions.length ? { restrictions } : {}),
    ...(individualNoise.length ? { individualNoise } : {}),
    ...(ajustes.webglMetadata === 'mask' ? { maskWebgl: true } : {}),
    ...(ajustes.fontes === 'on' ? { fonts: 'reduced' } : {}),
    ...(ajustes.graficos === 'on' ? { graphics: 'reduced' } : {}),
    ...(hardware ? { hardware } : {})
  })
}
