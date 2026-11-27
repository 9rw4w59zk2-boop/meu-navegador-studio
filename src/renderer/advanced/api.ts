import { useEffect, useState, useSyncExternalStore } from 'react'
import type { Configuracoes, EstadoMotor, StatusRede } from '../../shared/advanced/types'

/** Advanced requests never use the Normal profile bridge. */
type Bridge = { call(name: string, args: unknown[]): Promise<unknown>; on(channel: string, listener: (value: any) => void): () => void }
const bridge = () => (window.desktop as typeof window.desktop & {advanced: Bridge}).advanced
export const errorText = (error: unknown) => String(error instanceof Error ? error.message : error).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
export function reportError(error: unknown) {
  window.dispatchEvent(new CustomEvent('studio:advanced-error', {detail: errorText(error)}))
}
export async function chamar<T = any>(name: string, ...args: unknown[]): Promise<T> {
  try { return await bridge().call(name, args) as T }
  catch (cause) {
    const error = new Error(errorText(cause)) as Error & {advancedAction?: string}
    error.advancedAction = name
    throw error
  }
}
export const ouvir = (channel: string, listener: (value: any) => void) => bridge().on(channel, listener)

let contextVersion = 0
const contextListeners = new Set<() => void>()
const configListeners = new Set<(value: Configuracoes | null) => void>()
let configCache: Configuracoes | null = null
let configRequest: Promise<Configuracoes | null> | null = null
let networkCache: StatusRede | null = null
const networkListeners = new Set<() => void>()
let unlistenNetwork: (() => void) | undefined
let readingNetwork = false
function receiveNetwork(value: StatusRede) {
  const previous = networkCache
  networkCache = value
  const changed = previous && (previous.papel !== value.papel || previous.alvoAtivoId !== value.alvoAtivoId || (value.papel === 'principal' && previous.conectado !== value.conectado))
  if (changed) {
    contextVersion++
    configCache = null; configRequest = null
    configListeners.forEach(listener => listener(null))
    contextListeners.forEach(listener => listener())
  }
  networkListeners.forEach(listener => listener())
}
function subscribeNetwork(listener: () => void) {
  networkListeners.add(listener)
  const reconnecting = !unlistenNetwork
  if (reconnecting) unlistenNetwork = ouvir('rede', receiveNetwork)
  if ((reconnecting || !networkCache) && !readingNetwork) {
    readingNetwork = true
    void chamar<StatusRede>('rede').then(receiveNetwork).catch(reportError).finally(() => { readingNetwork = false })
  }
  return () => {
    networkListeners.delete(listener)
    if (!networkListeners.size) { unlistenNetwork?.(); unlistenNetwork = undefined }
  }
}
export const useRede = () => useSyncExternalStore(subscribeNetwork, () => networkCache)
export const useAdvancedContext = () => useSyncExternalStore(listener => { contextListeners.add(listener); return () => { contextListeners.delete(listener) } }, () => contextVersion)

export function useEstado(): EstadoMotor | null {
  const [state, setState] = useState<EstadoMotor | null>(null)
  const version = useAdvancedContext()
  useEffect(() => {
    let alive = true
    setState(null)
    void chamar<EstadoMotor>('estado').then(value => { if (alive) setState(value) }).catch(reportError)
    const dispose = ouvir('estado', value => { if (alive) setState(value) })
    return () => { alive = false; dispose() }
  }, [version])
  return state
}
function loadConfig() {
  const version = contextVersion
  configRequest ??= chamar<Configuracoes>('obterConfig').then(value => {
    if (version !== contextVersion) return null
    configCache = value; configListeners.forEach(listener => listener(value))
    return value
  }).catch(error => { reportError(error); return null }).finally(() => { if (version === contextVersion) configRequest = null })
  return configRequest
}
export function useConfig(): [Configuracoes | null, (patch: Partial<Configuracoes>) => Promise<boolean>] {
  const [value, setValue] = useState(configCache)
  const version = useAdvancedContext()
  useEffect(() => {
    configListeners.add(setValue)
    setValue(configCache)
    if (!configCache) void loadConfig()
    return () => { configListeners.delete(setValue) }
  }, [version])
  async function save(patch: Partial<Configuracoes>): Promise<boolean> {
    if (!configCache) return false
    const requestedVersion = contextVersion
    configCache = {...configCache, ...patch}
    configListeners.forEach(listener => listener(configCache))
    try {await chamar('salvarConfig', patch);return true}
    catch(error) {
      reportError(error)
      if (requestedVersion === contextVersion) { configCache = null; void loadConfig() }
      return false
    }
  }
  return [value, save]
}
export const formatarGB = (bytes: number) => (bytes / 1024 ** 3).toFixed(1) + ' GB'
