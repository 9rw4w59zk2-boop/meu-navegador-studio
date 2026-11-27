import {readPrivateJson,writePrivateJson} from './private-json';
import {advancedDataDir} from './runtime';
// Guarda as configurações, proxies e sugestões num arquivo JSON na pasta do usuário.
import { app } from 'electron'
import fs from 'node:fs'
import { normalizeSite } from '../../shared/advanced/site-url'
import path from 'node:path'
import type { FavoritoPerfil, ConfigRede, Configuracoes, FluxoIA, OpcoesCriacaoMassa, Proxy, Sugestao, RegistroOperacao, RecursosExtras } from '../../shared/advanced/types'

import type { LiveVps } from '../../shared/advanced/lives-vps'

interface Dados {
  livesVps?: LiveVps[]
  config: Configuracoes
  favoritosPerfis?: FavoritoPerfil[]
  operacoes?: RegistroOperacao[]
  historicosPerfis?: Record<string, import('../../shared/advanced/types').HistoricoPerfil[]>
  proxies: Proxy[]
  sugestoes: Sugestao[]
  sitesPorPerfil: Record<string, string>
  sitesExtras?: Record<string, string> // 2ª aba de cada perfil
  ponteiroSequencia: number
  proxiesUsadosNaRodada: string[]
  modeloAdicionar: OpcoesCriacaoMassa // como os perfis do "+1 / Adicionar" são criados (última criação em massa)
  rede: ConfigRede // papel deste PC (único, principal ou secundário)
  ia: { endereco: string; fluxos: FluxoIA[]; autoDesligar?: boolean; token?: string; tokenOrigin?: string } // ComfyUI deste PC e os fluxos importados
}

export const REDE_PADRAO: ConfigRede = { papel: 'unico', endereco: '', codigo: '', meuCodigo: '' }

export const MODELO_PADRAO: OpcoesCriacaoMassa = {
  quantidade: 1,
  nomeBase: 'Teste',
  comecarDe: 1,
  modoProxy: 'lista',
  tipoProxy: 'http',
  etiqueta: 'Testes',
  sistema: 'windows'
}

export const EXTRAS_PADRAO: RecursosExtras = {
  retryLeituras: false,
  diarioOperacoes: false,
  historicoPersistente: false,
  categorizarFalhas: false,
  detectarIpsRepetidos: false,
  historicoTestesProxy: false,
  validadeProxyInformativa: false,
  validarAbertura: false
}

export const CONFIG_PADRAO: Configuracoes = {
  recursosExtras: { ...EXTRAS_PADRAO },
  predefinicoesPrivacidade: [],
  predefinicaoPrivacidadePadrao: 'anonimo',
  siteInicial: 'https://www.google.com',
  conferirIp: true,
  testarProxyAntes: false,
  reabrirSeCair: true,
  tentativasReabrir: 3,
  limitadorRam: true,
  limiteRam: 90,
  limparRamAuto: true,
  usarListaDeProxies: false,
  modoDistribuicao: 'sequencia',
  tipoProxyPadrao: 'http',
  miniaturas: 'normal',
  intervaloVerificacao: 10,
  iniciarComWindows: false,
  fecharTodosAoSair: true,
  manterAtivas: true,
  aberturasSimultaneas: 2,
  intervaloEntreAberturasMs: 1500,
  reorganizarAposLote: true,
  cookiesPadrao: 'recusar',
  diagnosticoReproducao: true,
  recuperarTravamento: true,
  apagarAoSair: false,
  etiquetaApagarAoSair: 'Testes',
  janelas: {
    ativo: true,
    largura: 320,
    altura: 520,
    colunas: 6,
    linhas: 2,
    ordem: 'blocos-3x2',
    espaco: 0,
    monitores: []
  },
  repoAtualizacao: '9rw4w59zk2-boop/meu-navegador-studio'
}

const arquivo = () => path.join(advancedDataDir(), 'advanced-config.private')

let dados: Dados = {
  config: CONFIG_PADRAO,
  proxies: [],
  sugestoes: [],
  sitesPorPerfil: {},
  ponteiroSequencia: 0,
  proxiesUsadosNaRodada: [],
  modeloAdicionar: MODELO_PADRAO,
  rede: REDE_PADRAO,
  ia: { endereco: '', fluxos: [] }
}

export function carregar(): void {
  const lido=readPrivateJson<Partial<Dados>>(arquivo(),{});
  dados={...dados,...lido,config:{...CONFIG_PADRAO,...lido.config,recursosExtras:{...EXTRAS_PADRAO,...lido.config?.recursosExtras},janelas:{...CONFIG_PADRAO.janelas,...lido.config?.janelas}}};
  dados.config.repoAtualizacao=CONFIG_PADRAO.repoAtualizacao;
}

let timer: NodeJS.Timeout | undefined
export function salvarAgora(): void {
  clearTimeout(timer);writePrivateJson(arquivo(),dados);
}

export function salvar(): void {
  clearTimeout(timer)
  timer = setTimeout(() => { try { salvarAgora(); } catch (e) { console.error('Não foi possível salvar a configuração privada do Avançado.'); } }, 200)
}

export const store = {
  get operacoes(): RegistroOperacao[] {
    return [...(dados.operacoes ?? [])]
  },
  registrarOperacao(op: RegistroOperacao) {
    if (!dados.config.recursosExtras?.diarioOperacoes) return
    dados.operacoes ??= []
    const i = dados.operacoes.findIndex((x) => x.id === op.id)
    if (i >= 0) dados.operacoes[i] = op
    else dados.operacoes.push(op)
    if (dados.operacoes.length > 300) dados.operacoes.splice(0, dados.operacoes.length - 300)
    salvar()
  },
  reconhecerOperacoes() {
    const pendentes = (dados.operacoes ?? []).filter((x) => x.estado === 'pendente')
    for (const op of pendentes) { op.estado = 'revisada'; op.atualizadoEm = Date.now(); op.detalhe = 'Operação interrompida; conferir estado real no Chromium antes de repetir.' }
    if (pendentes.length) salvar()
    return pendentes.length
  },
  get historicosPerfis() { return dados.historicosPerfis ?? {} },
  salvarHistoricoPerfil(id: string, lista: import('../../shared/advanced/types').HistoricoPerfil[]) {
    if (!dados.config.recursosExtras?.historicoPersistente) return
    dados.historicosPerfis ??= {}
    dados.historicosPerfis[id] = lista.slice(-60)
    const ids = Object.keys(dados.historicosPerfis)
    if (ids.length > 200) delete dados.historicosPerfis[ids[0]]
    salvar()
  },
  get config() {
    return dados.config
  },
  setConfig(parcial: Partial<Configuracoes>) {
    parcial = { ...parcial, ...(parcial.siteInicial === undefined ? {} : { siteInicial: normalizeSite(parcial.siteInicial) }) }
    dados.config = { ...dados.config, ...parcial, recursosExtras: parcial.recursosExtras ? { ...EXTRAS_PADRAO, ...dados.config.recursosExtras, ...parcial.recursosExtras } : dados.config.recursosExtras }
    salvar()
    return dados.config
  },
  get proxies() {
    return dados.proxies
  },
  setProxies(lista: Proxy[]) {
    dados.proxies = lista
    salvar()
  },
  get sugestoes() {
    return dados.sugestoes
  },
  setSugestoes(lista: Sugestao[]) {
    dados.sugestoes = lista
    salvar()
  },
  get sitesPorPerfil() {
    return dados.sitesPorPerfil
  },
  get sitesExtras(): Record<string, string> {
    return (dados.sitesExtras ??= {})
  },
  setSite2(perfilId: string, site: string) {
    site = normalizeSite(site, true)
    dados.sitesExtras ??= {}
    if (site) dados.sitesExtras[perfilId] = site
    else delete dados.sitesExtras[perfilId]
    salvar()
  },
  setSite(perfilId: string, site: string) {
    site = normalizeSite(site, true)
    if (site) dados.sitesPorPerfil[perfilId] = site
    else delete dados.sitesPorPerfil[perfilId]
    salvar()
  },
  get ponteiroSequencia() {
    return dados.ponteiroSequencia
  },
  set ponteiroSequencia(v: number) {
    dados.ponteiroSequencia = v
    salvar()
  },
  get usadosNaRodada() {
    return dados.proxiesUsadosNaRodada
  },
  set usadosNaRodada(v: string[]) {
    dados.proxiesUsadosNaRodada = v
    salvar()
  },
  get favoritosPerfis() { return dados.favoritosPerfis ?? [] },
  salvarFavoritosPerfis(lista: FavoritoPerfil[]) {
    const anteriores = dados.favoritosPerfis
    dados.favoritosPerfis = lista
    try {
      salvarAgora()
    } catch (e) {
      dados.favoritosPerfis = anteriores
      throw e
    }
  },
  get livesVps() { return dados.livesVps ?? [] },
  salvarLivesVps(lista: LiveVps[]) {
    const anteriores = dados.livesVps
    dados.livesVps = lista
    try {
      salvarAgora()
    } catch (e) {
      dados.livesVps = anteriores
      throw e
    }
  },
  get modeloAdicionar(): OpcoesCriacaoMassa {
    const modelo = { ...MODELO_PADRAO, ...(dados.modeloAdicionar ?? {}) }
    return { ...modelo, site: normalizeSite(modelo.site ?? '', true), site2: modelo.site2 === undefined ? undefined : normalizeSite(modelo.site2, true) }
  },
  set modeloAdicionar(v: OpcoesCriacaoMassa) {
    dados.modeloAdicionar = { ...v, site: normalizeSite(v.site ?? '', true), site2: v.site2 === undefined ? undefined : normalizeSite(v.site2, true) }
    salvar()
  },
  get rede(): ConfigRede {
    return { ...REDE_PADRAO, ...(dados.rede ?? {}) }
  },
  set rede(v: ConfigRede) {
    dados.rede = v
    salvarAgora()
  },
  get ia() {
    return { endereco: dados.ia?.endereco ?? '', fluxos: dados.ia?.fluxos ?? [], autoDesligar: dados.ia?.autoDesligar, token:dados.ia?.token, tokenOrigin:dados.ia?.tokenOrigin }
  },
  set ia(v: Dados['ia']) {
    dados.ia = v
    salvar()
  }
}



export function cancelPendingStoreSave(){clearTimeout(timer);timer=undefined;}

export const snapshotStore=()=>structuredClone(dados);
export function restoreStore(value:Dados){clearTimeout(timer);timer=undefined;dados=structuredClone(value);}
