import { consultarLiveVps } from './painel-vps'
import { normalizarLiveVps, type LiveVpsEntrada } from '../../shared/advanced/lives-vps'
// Ponto de partida do programa: cria a janela e liga a interface ao motor.
import { app, BrowserWindow, ipcMain, shell, dialog, type IpcMainInvokeEvent } from 'electron'
import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import type { CicloProgramado, ConfiguracaoFavorito, EncerramentoCiclo, FavoritoPerfil, Configuracoes, OpcoesCriacaoMassa, ProgressoCriacao, Proxy } from '../../shared/advanced/types'
import { configuracaoFavorito, horasCicloValidas, siteFavorito } from '../../shared/advanced/favoritos'
import { normalizeSite } from '../../shared/advanced/site-url'
import * as nativeProfiles from './native-profiles'
import { listarMonitores } from './janelas'
import { Motor } from './motor'
import { lerLinha, lerLista, marcarUsado, mesclarNaLista, proximoNaoUsado, ProxiesEsgotados, proxyParaTexto, repetirLista, testarVarios, zerarContagem } from './proxies'
import { carregar, salvarAgora, cancelPendingStoreSave, snapshotStore, restoreStore, store } from './store'
import { iniciarLog, disposeLog, limparLogs, linhaDeTexto, logAviso, logErro, logInfo, logOk, pastaLogs, todosOsLogs } from './log'
import { sortearDuracao, sortearSistemas } from '../../shared/advanced/sorteio'
import { EDICAO } from '../../shared/advanced/edicao'
import { novoCodigo, procurarNaRede } from './rede'
import { RedeCentral } from './rede-central'
import * as galeria from './ia/galeria'
import { lerHardware } from './hardware'
import { acoesObs } from './obs'
import type { TrabalhoIA } from '../../shared/advanced/types'
import type { ConfigRede, EntradaLog } from '../../shared/advanced/types'

import {configureRuntime,parentWindow,advancedDataDir,type AdvancedServices} from './runtime';
import {validateCall,validateConfig} from './validation';
import {advancedActionSet,advancedEventSet} from '../../shared/advanced/contract';
import {registrarIA,disposeIA,desligarIA,ligarIA,suspensionState,restoreSuspensionState} from './ia';
import * as promptService from './ia/prompt';
import {disposeObs} from './obs';
import type {InfoAtualizacao} from '../../shared/advanced/types';
import type {StudioUpdate} from '../../shared/studio';

export function registerAdvanced(trustedWindow:(event:IpcMainInvokeEvent)=>BrowserWindow,services:AdvancedServices) {
configureRuntime(services);
carregar();
let motor!:Motor;let rede!:RedeCentral;
try {
motor=new Motor();
let disposed=false;
let shuttingDown=false;
let preparing:Promise<void>|null=null;
const profileMutations=new Set<Promise<unknown>>();
let persistTail:Promise<unknown>=Promise.resolve();
let finalized=false;
let previousPause=false;let previousIA:ReturnType<typeof suspensionState>;
let remoteUpdateTask:Promise<unknown>|null=null;
function enviarTela(canal:string,dado:unknown) {
 if(!advancedEventSet.has(canal)||disposed)return;
 const window=services.getWindow();
 if(window&&!window.isDestroyed()&&!window.webContents.isDestroyed())window.webContents.send('advanced:event',{canal,args:[dado]});
}
const PERSIST_ACTIONS=new Set(['salvarConfig','salvarPredefinicoesLocais','definirSite','alterarSitesEmMassa','salvarProxies','adicionarProxies','repetirProxies','zerarContagem','adicionarSugestao','apagarSugestao','salvarFavoritoPerfil','apagarFavoritoPerfil','salvarLiveVps','removerLiveVps','marcarOperacoesRevisadas','salvarRede','salvarPcRemoto','removerPcRemoto','selecionarPcDestino','novoCodigo','iaAutoDesligar','iaConectar','iaImportarFluxo','iaApagarFluxo']);
const REMOTE_DENIED=new Set(['salvarRede','novoCodigo','salvarPcRemoto','removerPcRemoto','selecionarPcDestino','exportarBackupLocal','promptConfig','salvarPromptConfig','obsConfig','salvarObsConfig','abrirPastaLogs','abrirPastaGaleria','mostrarNaPasta','procurarPcs']);
function estadoAtualizacao():InfoAtualizacao {
 const s=services.updater?.status()??{current:app.getVersion(),status:'unavailable' as const};
 const states:Record<StudioUpdate['status'],InfoAtualizacao['status']>={idle:'em-dia',unavailable:'nao-configurado',checking:'verificando',available:'disponivel',current:'em-dia',downloading:'baixando',ready:'pronta',installing:'baixando',error:'erro'};
 return {versaoAtual:s.current,status:states[s.status],novaVersao:s.next,progresso:s.percent,erro:s.message};
}
async function verificar(){if(!services.updater)throw Error('Atualizador indisponível.');await services.updater.check();return estadoAtualizacao();}
async function atualizarAgora(){
 const u=services.updater;if(!u)throw Error('Atualizador indisponível.');
 if(u.status().status==='available')await u.download();
 if(u.status().status==='ready')await u.install(parentWindow());
 return estadoAtualizacao();
}
async function procurarEInstalar(){
 if(remoteUpdateTask)return {versao:services.updater?.status().next??null,atual:app.getVersion(),estado:'preparando',confirmacaoNoDestino:true};
 const result=await verificar();if(result.status==='erro')throw Error(result.erro||'O secundário não conseguiu verificar a atualização.');
 if(result.status==='em-dia')return {versao:null,atual:app.getVersion(),estado:'em-dia',confirmacaoNoDestino:false};
 remoteUpdateTask=atualizarAgora().catch(e=>{logErro('Atualização',String(e instanceof Error?e.message:e));enviarTela('atualizacao',estadoAtualizacao());rede.transmitir('atualizacao',estadoAtualizacao());}).finally(()=>{remoteUpdateTask=null;});
 return {versao:result.novaVersao??null,atual:app.getVersion(),estado:'preparando',confirmacaoNoDestino:true};
}
// Eventos do motor deste PC (Ao vivo, logs, progresso…).
// No modo Principal, quem trabalha é o outro PC: só os logs locais (da conexão) aparecem na tela.
// No modo Secundário, além da tela daqui, vão também para o PC principal.
function enviar(canal: string, dado: unknown) {
  if (rede.papel === 'principal') {
    if (canal === 'logs') enviarTela(canal, dado)
    return
  }
  enviarTela(canal, dado)
  rede.transmitir(canal, dado)
  // só este PC: o resultado da IA vai direto para a galeria daqui
  if (canal === 'ia-trabalho' && rede.papel === 'unico') guardarResultado(dado as TrabalhoIA, (n, a) => executarLocal(n, a))
}

// Quando uma imagem/vídeo fica pronto, o PC principal busca e guarda na galeria dele.
const jaGuardados = new Set<string>()
async function guardarResultado(t: TrabalhoIA, buscar: (nome: string, args: unknown[]) => Promise<unknown>) {
  if (t.status !== 'pronto' || jaGuardados.has(t.id)) return
  jaGuardados.add(t.id)
  try {
    const r = (await buscar('iaBaixarResultado', [t.id])) as Parameters<typeof galeria.salvarNaGaleria>[0]
    const salvos = galeria.salvarNaGaleria(r)
    logOk('IA', `${salvos.length} arquivo(s) salvos na galeria.`)
    enviarTela('galeria', salvos)
  } catch (e: any) {
    jaGuardados.delete(t.id)
    logErro('IA', `Não consegui trazer o resultado para a galeria: ${e.message}`)
  }
}

// Acompanhar operações simultâneas independentemente do PC exibido na interface.
type CriacaoRemota = { pcId: string; pcNome: string; progresso: ProgressoCriacao; iniciadoEm: number }
const criacoesRemotas = new Map<string, CriacaoRemota>()
function atualizarCriacaoRemota(pcId: string, progresso: ProgressoCriacao) {
  const item = criacoesRemotas.get(pcId)
  if (!item) return
  item.progresso = progresso
  enviarTela('criacoes-remotas', [...criacoesRemotas.values()])
}

// Logs que vêm do outro PC ganham outro número para não se misturarem com os daqui.
const ID_REMOTO = 1_000_000_000
const marcarRemotos = (l: EntradaLog[]) => l.map((e) => ({ ...e, id: e.id + ID_REMOTO, origem: e.origem }))

let cicloProgramado: CicloProgramado | null = null
let timerCiclo: NodeJS.Timeout | undefined
let criandoLote = false

function validarEncerramento(ciclo?: EncerramentoCiclo) {
  if (!ciclo) return
  if (!horasCicloValidas(ciclo.horas) || !['encerrar-navegadores', 'fechar-programa'].includes(ciclo.acao))
    throw new Error('Escolha uma ação e informe um tempo entre 1 minuto e 168 horas.')
}

function programarEncerramento({ horas, acao }: EncerramentoCiclo) {
  cicloProgramado = { terminaEm: Date.now() + horas * 3_600_000, acao, encerrando: false }
  timerCiclo = setTimeout(async () => {
    if (!cicloProgramado) return
    cicloProgramado.encerrando = true
    try {
      await motor.encerrarCiclo()
      logOk('Ciclo', 'Ciclo encerrado pelo temporizador.')
      if (acao === 'fechar-programa') {
        salvarAgora()
        motor.pausar()
        logInfo('Ciclo','Rotina Avançada concluída. O modo Normal continua disponível.')
      }
    } catch (e) {
      logErro('Ciclo', String(e instanceof Error ? e.message : e))
      motor.avisar('Falha ao encerrar o ciclo. Consulte os Logs.')
    } finally {
      cicloProgramado = null
    }
  }, horas * 3_600_000)
}

// Todas as funções que a interface pode chamar.
const acoes: Record<string, (...args: any[]) => unknown> = {
  // configurações
  obterConfig: () => store.config,
  listarPredefinicoesLocais: () => ({
    predefinicoesPrivacidade:store.config.predefinicoesPrivacidade ?? [],
    predefinicaoPrivacidadePadrao:store.config.predefinicaoPrivacidadePadrao ?? 'anonimo'
  }),
  salvarPredefinicoesLocais: (pedido:unknown) => {
    if(!pedido || typeof pedido!=='object' || Array.isArray(pedido) ||
       Object.keys(pedido).some(k=>!['predefinicoesPrivacidade','predefinicaoPrivacidadePadrao'].includes(k)))
      throw Error('Preferências de privacidade inválidas.');
    store.setConfig(validateConfig(pedido,store.config));
    return true;
  },
  salvarConfig: (parcial: Partial<Configuracoes>) => {
    const antes = store.config
    const cfg = store.setConfig(validateConfig(parcial,antes))
    salvarAgora()
    if (parcial.miniaturas) motor.agendarMiniaturas()
    if (parcial.intervaloVerificacao !== undefined || parcial.diagnosticoReproducao !== undefined) motor.agendarVerificacao()
    if (parcial.iniciarComWindows !== undefined) app.setLoginItemSettings({ openAtLogin: parcial.iniciarComWindows })
    return cfg
  },
  monitores: () => listarMonitores(),
  versao: () => app.getVersion(),
  operacoes: () => store.operacoes,
  marcarOperacoesRevisadas: () => store.reconhecerOperacoes(),
  exportarBackupLocal: async () => {
    salvarAgora()
    const data = new Date().toISOString().replace(/[:.]/g, '-')
    const r = await dialog.showSaveDialog(parentWindow(), {
      title: 'Salvar backup privado do modo Avançado',
      defaultPath: 'Studio-Avancado-backup-' + data + '.private',
      filters: [{ name: 'Backup privado deste Windows', extensions: ['private'] }]
    })
    if (r.canceled || !r.filePath) return { cancelado: true }
    const origem = path.join(advancedDataDir(), 'advanced-config.private')
    fs.copyFileSync(origem, r.filePath,fs.constants.COPYFILE_EXCL)
    logOk('Backup', 'Configurações do aplicativo exportadas para uma cópia local.')
    return { cancelado: false, caminho: r.filePath }
  },

  listarLivesVps: () => store.livesVps,
  testarLiveVps: (id: string, senha: string) => {
    const live = store.livesVps.find((item) => item.id === id)
    if (!live) throw new Error('Live cadastrada não encontrada.')
    return consultarLiveVps(live.painel, live.live, senha)
  },
  salvarLiveVps: (entrada: LiveVpsEntrada, id?: string) => {
    const vinculada = normalizarLiveVps(entrada)
    const lista = store.livesVps
    if (id && !lista.some((live) => live.id === id)) throw new Error('Live cadastrada não encontrada.')
    if (lista.some((live) => live.id !== id && live.painel === vinculada.painel && live.live === vinculada.live))
      throw new Error('Essa live já está cadastrada para esse painel.')
    const item = { ...vinculada, id: id ?? randomUUID() }
    store.salvarLivesVps(id ? lista.map((live) => live.id === id ? item : live) : [...lista, item])
    return store.livesVps
  },
  removerLiveVps: (id: string) => {
    store.salvarLivesVps(store.livesVps.filter((live) => live.id !== id))
    return store.livesVps
  },

  listarFavoritosPerfis: () => store.favoritosPerfis,
  salvarFavoritoPerfil: (nome: string, site: string, opcoes?: ConfiguracaoFavorito, id?: string) => {
    const titulo = nome.trim()
    if (!titulo) throw new Error('Informe o nome do favorito.')
    const atual = store.favoritosPerfis.find((f) => f.id === id)
    if (id && !atual) throw new Error('Favorito não encontrado.')
    validarEncerramento(opcoes?.encerrarCiclo)
    const favorito: FavoritoPerfil = {
      id: atual?.id ?? randomUUID(), nome: titulo, site: siteFavorito(site),
      configuracao: opcoes ? configuracaoFavorito(opcoes) : atual?.configuracao
    }
    store.salvarFavoritosPerfis([favorito, ...store.favoritosPerfis.filter((f) => f.id !== favorito.id)])
    return store.favoritosPerfis
  },
  apagarFavoritoPerfil: (id: string) => {
    store.salvarFavoritosPerfis(store.favoritosPerfis.filter((f) => f.id !== id))
    return store.favoritosPerfis
  },
  cicloProgramado: () => cicloProgramado,
  cancelarEncerramentoCiclo: () => {
    if (cicloProgramado?.encerrando) throw new Error('O ciclo já está sendo encerrado.')
    clearTimeout(timerCiclo)
    cicloProgramado = null
  },

  // Chromium e perfis
  testarMotor: async () => {
    const r = await nativeProfiles.testarConexao()
    if (r.nuvem && r.local) logOk('Chromium', 'Conexão com o Chromium OK (conta e app aberto).')
    else logErro('Chromium', `Teste de conexão: conta ${r.nuvem ? 'ok' : 'falhou'}, app no PC ${r.local ? 'ok' : 'não encontrado'}${r.erro ? ` · ${r.erro}` : ''}`)
    return r
  },
  listarPerfis: async () => {
    try {
      motor.perfis = await nativeProfiles.listarPerfis()
    } catch (e: any) {
      logErro('Chromium', `Não consegui listar os perfis: ${e.message}`)
      throw e
    }
    return motor.perfis
  },
  definirSite: (perfilId: string, site: string) => {
    site = normalizeSite(site, true)
    store.setSite(perfilId, site)
    const p = motor.perfis.find((x) => x.id === perfilId)
    if (p) p.site = site || undefined
  },
  alterarSitesEmMassa: async (ids: string[], site: string) => {
    const url = normalizeSite(site)
    // Reconsulta o Chromium para evitar editar IDs inexistentes ou de outra conta.
    const atuais = await nativeProfiles.listarPerfis()
    motor.perfis = atuais
    const existentes = new Set(atuais.map((p) => p.id))
    const unicos = [...new Set(ids)].filter((id) => typeof id==='string' && existentes.has(id))
    if (!unicos.length) throw new Error('Nenhum perfil existente foi selecionado.')
    for (const id of unicos) {
      store.setSite(id, url)
      const p = atuais.find((item) => item.id === id)
      if (p) p.site = url
    }
    // Confirma a persistência antes de anunciar conclusão.
    salvarAgora()
    logOk('Perfis', `Link de abertura atualizado em ${unicos.length} perfil(is), sem alterar proxies ou perfis.`)
    return { alterados: unicos.length, solicitados: ids.length }
  },
  apagarPerfis: async (ids: string[]) => {
    const erros: string[] = []
    // fecha antes os navegadores desses perfis que estiverem abertos
    const abertos = motor.estado().navegadores.filter((n) => ids.includes(n.perfilId)).map((n) => n.slot)
    if (abertos.length) await motor.encerrar(abertos)
    logInfo('Perfis', `Apagando ${ids.length} perfis…`)
    for (const id of ids) {
      try {
        await nativeProfiles.apagarPerfil(id)
      } catch (e: any) {
        erros.push(e.message)
        logErro('Perfis', `Não apagou o perfil ${id}: ${e.message}`)
      }
    }
    logOk('Perfis', `${ids.length - erros.length} de ${ids.length} perfis apagados.`)
    motor.perfis = await nativeProfiles.listarPerfis().catch(() => motor.perfis)
    return erros
  },
  criarEmMassa: async (o: OpcoesCriacaoMassa) => {
    if (!Number.isInteger(o.quantidade) || o.quantidade < 1 || o.quantidade > LIMITE_PLANO)
      throw new Error('Informe uma quantidade entre 1 e 100 perfis.')
    if (criandoLote || cicloProgramado) throw new Error('Aguarde a criação ou o ciclo deste PC terminar. Você pode cancelar o temporizador na tela Perfis.')
    validarEncerramento(o.encerrarCiclo)
    criandoLote = true
    try {
      const prog = await criarLote(o)
      if (o.encerrarCiclo && prog.estado === 'concluido' && prog.feitos > prog.erros.length) programarEncerramento(o.encerrarCiclo)
      enviar('progresso-criacao', prog)
      return prog
    } finally {
      criandoLote = false
    }
  },

  // navegadores
  estado: () => motor.estado(),
  abrirPerfis: (ids: string[]) => motor.abrir(motor.perfis.filter((p) => ids.includes(p.id))),
  responderProxies: (r: RespostaProxies) => {
    const f = responderPergunta
    responderPergunta = null
    f?.(r)
  },
  adicionar: (n: number) => {
    filaAdicionar = filaAdicionar.then(() => adicionarNovos(n)).catch((e) => motor.avisar(String(e?.message ?? e)))
  },
  f5: (slot: number) => motor.f5(slot),
  verificarVideoAgora: (slot: number) => motor.verificarAgora(slot),
  testarPlayLocal: (slot: number) => motor.testarPlayLocal(slot),
  retomarDiagnostico: (slot: number) => motor.retomarDiagnostico(slot),
  ajustarCronometros: (slots: number[], tipo: 'f5' | 'fechamento', tempo: import('../../shared/advanced/types').TempoAberto, aoAcabar?: 'fechar' | 'reabrir', tempoFechadoMinutos?: number | null, tempoFechado?: import('../../shared/advanced/types').TempoAberto | null) =>
    motor.ajustarCronometros(slots, tipo, tempo, aoAcabar, tempoFechadoMinutos, tempoFechado),
  cancelarCiclo: (slot: number) => motor.cancelarCiclo(slot),
  alterarEsperaCiclo: (slot: number, minutos: number) => motor.alterarEsperaCiclo(slot, minutos),
  reabrirCicloAgora: (slot: number) => motor.reabrirCicloAgora(slot),
  recarregarComErro: () => motor.recarregarComErro(),
  encerrar: (slots: number[]) => motor.encerrar(slots),
  encerrarTodos: () => motor.encerrarTodos(),
  reabrirTodosEmNovoSite: (url: string) => motor.reabrirTodosEmNovoSite(url),
  substituir: (slot: number, opcoes: Parameters<Motor['substituir']>[1]) => motor.substituir(slot, opcoes),
  substituirTodosComErro: () => motor.substituirTodosComErro(),
  pausar: () => motor.pausar(),
  retomar: () => motor.retomar(),
  organizarTodos: () => motor.organizarTodos(),
  escolherGrupoJanelas: (grupo: number) => motor.escolherGrupo(grupo),
  diagnosticarProxyPerfil: (slot: number) => motor.diagnosticarProxy(slot),
  diagnosticoRedeLocal: () => ({
    versao: app.getVersion(), edicao: EDICAO, hora: Date.now(),
    navegadores: motor.estado().navegadores.length, fila: motor.estado().fila
  }),
  diagnosticoRede: async () => {
    if (rede.status.papel !== 'principal') return {
      ok: true, local: true, versao: app.getVersion(), navegadores: motor.estado().navegadores.length
    }
    if (!rede.conectado) throw new Error('PC secundário não conectado')
    const inicio = Date.now()
    const r = await rede.chamar('diagnosticoRedeLocal', [], 10000)
    return { ok: true, local: false, latenciaMs: Date.now() - inicio, remoto: r }
  },
  trazerParaFrente: (slot: number) => motor.trazerParaFrente(slot),
  abasNavegador: (slot: number) => motor.abas(slot),
  escolherAba: (slot: number, i: number) => motor.escolherAba(slot, i),
  clicarNavegador: (slot: number, x: number, y: number, botao?: 'left' | 'right', duplo?: boolean) => motor.clicar(slot, x, y, botao, duplo),
  rolarNavegador: (slot: number, x: number, y: number, dy: number) => motor.rolar(slot, x, y, dy),
  digitarNavegador: (slot: number, texto: string, tecla?: string) => motor.digitar(slot, texto, tecla),
  miniaturaGrande: (slot: number) => motor.miniaturaGrande(slot),
  limparAvisos: () => motor.limparAvisos(),

  // proxies
  proxies: () => store.proxies,
  adicionarProxies: (texto: string) => {
    const novos = lerLista(texto, store.config.tipoProxyPadrao)
    store.setProxies([...store.proxies, ...novos])
    return store.proxies
  },
  salvarProxies: (lista: Proxy[]) => {
    store.setProxies(lista)
    return lista
  },
  testarProxies: async (ids?: string[]) => {
    const alvo = ids ? store.proxies.filter((p) => ids.includes(p.id)) : store.proxies
    logInfo('Proxies', `Testando ${alvo.length} proxies…`)
    await testarVarios(alvo, 10, (p) => {
      enviar('proxies', store.proxies)
      const t = p.ultimoTeste
      if (t?.ok) logOk('Proxies', `Proxy ${p.tipo} funcionando · ${t.ms} ms`)
      else logErro('Proxies', `Proxy ${p.tipo} falhou: ${t?.erro}`)
    })
    store.setProxies(store.proxies)
    logInfo('Proxies', `Teste terminou: ${alvo.filter((p) => p.ultimoTeste?.ok).length} de ${alvo.length} funcionando.`)
    return store.proxies
  },
  testarTexto: async (texto: string) => {
    const lista = lerLista(texto, store.config.tipoProxyPadrao)
    return testarVarios(lista, 10)
  },
  repetirProxies: () => {
    logInfo('Proxies', 'Lista de proxies liberada de novo (Repetir).')
    repetirLista()
    motor.retomar()
  },
  zerarContagem: () => {
    zerarContagem()
    return store.proxies
  },

  // memória
  limparRam: () => motor.limparRam(),

  // logs
  logs: () => todosOsLogs(),
  limparLogs: () => limparLogs(),
  abrirPastaLogs: () => shell.openPath(pastaLogs()),
  textoDosLogs: (ids?: number[]) =>
    todosOsLogs()
      .filter((e) => !ids || ids.includes(e.id))
      .map(linhaDeTexto)
      .join('\n'),

  // sugestões
  sugestoes: () => store.sugestoes,
  adicionarSugestao: (texto: string) => {
    store.setSugestoes([{ id: randomUUID(), texto, quando: Date.now() }, ...store.sugestoes])
    return store.sugestoes
  },
  apagarSugestao: (id: string) => {
    store.setSugestoes(store.sugestoes.filter((s) => s.id !== id))
    return store.sugestoes
  },

  // atualizações
  estadoAtualizacao: () => estadoAtualizacao(),
  verificarAtualizacao: () => verificar(),
  atualizarAgora: async (junto?: boolean) => {
    // "atualizar os dois juntos": manda o secundário atualizar antes de este PC fechar para instalar
    if (junto && rede.status.papel === 'principal' && rede.conectado) await acoes.atualizarOutroPc()
    return atualizarAgora()
  },
  procurarEInstalar: () => procurarEInstalar(),
  estadoAtualizacaoOutro: () => (rede.status.papel === 'principal' && rede.conectado ? rede.chamar('estadoAtualizacao', [], 15000) : null),
  atualizarOutroPc: async () => {
    if (!(rede.status.papel === 'principal' && rede.conectado)) throw new Error('O PC secundário não está conectado.')
    const r = (await rede.chamar('procurarEInstalar', [], 120_000)) as { versao: string | null; atual: string;estado:string;confirmacaoNoDestino:boolean }
    logInfo('Atualização', r.versao ? `PC secundário: preparo da v${r.versao} solicitado. A instalação exige confirmação na janela daquele PC.` : `PC secundário já está na versão mais recente (v${r.atual}).`)
    return r
  }
}

async function criarLote(o: OpcoesCriacaoMassa): Promise<ProgressoCriacao> {
  o = { ...o, site: normalizeSite(o.site ?? '', true), site2: o.site2 === undefined ? undefined : normalizeSite(o.site2, true) }
  const prog: ProgressoCriacao = { feitos: 0, total: o.quantidade, erros: [], criados: 0, pulados: 0, estado: 'executando', terminou: false }
  // proxies colados aqui também vão para a lista salva (aba Proxies), para o "+1 / Adicionar" continuar dela
  const fornecidos = o.modoProxy === 'lista' ? lerLista(o.listaProxies ?? '', o.tipoProxy) : []
  const unico = o.modoProxy === 'mesmo' ? lerLinha(o.proxyUnico ?? '', o.tipoProxy) : null
  if ((o.modoProxy === 'lista' && !fornecidos.length) || (o.modoProxy === 'mesmo' && !unico))
    throw new Error('Informe um proxy válido antes de iniciar a criação.')
  if (o.atualizarProxyExistente && !fornecidos.length && !unico)
    throw new Error('Informe os novos proxies antes de atualizar os perfis existentes.')
  // Sem um inventário confirmado, não há como garantir reutilização segura no retry.
  const jaExistem = await nativeProfiles.listarPerfis()
  const existingNames=new Set(jaExistem.map(p=>p.nome))
  const newCount=Array.from({length:o.quantidade},(_,i)=>o.nomeBase+' '+(o.comecarDe+i)).filter(name=>!existingNames.has(name)).length
  const reservations=o.catalog?await (await import('../catalog-session')).reserveReferences('primary',o.catalog,newCount,'advanced'):[]
  if (typeof o.manterAtivas === 'boolean' && o.manterAtivas !== store.config.manterAtivas)
    store.setConfig({ manterAtivas: o.manterAtivas })
  const lista: Proxy[] = fornecidos.length ? mesclarNaLista(fornecidos) : []
  store.modeloAdicionar = { ...o, listaProxies: undefined, proxyUnico: undefined }
  // nomes que já existem são pulados: assim, rodar de novo cria só os que faltaram
  const existentes = new Map(jaExistem.map((p) => [p.nome, p]))
  logInfo('Criação', `Criando ${o.quantidade} perfis: ${o.nomeBase} ${o.comecarDe} a ${o.nomeBase} ${o.comecarDe + o.quantidade - 1}${o.abrirAoCriar ? ', abrindo cada um' : ''}.`)
  enviar('progresso-criacao', { ...prog })
  let pulados = 0
  const sistemas =
    o.sistema === 'sorteado'
      ? sortearSistemas(o.quantidade, o.porcentagens ?? { windows: 100, macos: 0, linux: 0 })
      : Array(o.quantidade).fill(o.sistema)
  for (let i = 0; i < o.quantidade; i++) {
    if(shuttingDown){prog.estado='interrompido';prog.erroLote='Criação interrompida pelo encerramento do Studio.';break;}
    const nome = `${o.nomeBase} ${o.comecarDe + i}`
    const proxy = o.modoProxy === 'lista' && lista.length ? lista[i % lista.length] : unico
    const existente = existentes.get(nome)
    if (existente) {
      if(o.catalog || o.region){prog.pulados=++pulados;prog.feitos=i+1;enviar('progresso-criacao',{...prog});continue;}
      if (o.atualizarProxyExistente && proxy) {
        try {
          if (motor.perfilOcupado(existente.id)) throw new Error('Encerre o ciclo anterior para trocar o proxy.')
          await nativeProfiles.trocarProxyDoPerfil(existente.id, proxy)
          existente.proxyTexto = proxyParaTexto(proxy)
          if (o.modoProxy === 'lista') marcarUsado(proxy)
        } catch (e) {
          const mensagem = e instanceof Error ? e.message : String(e)
          prog.erros.push(`${nome}: ${mensagem}`)
          logErro('Criação', `Falha ao trocar o proxy de ${nome}: ${mensagem}`)
          prog.feitos = i + 1
          enviar('progresso-criacao', { ...prog })
          continue
        }
      }
      // Perfis com nomes existentes reutilizam o cadastro, MAS precisam receber o site
      // solicitado nesta criação. Antes abriam o URL antigo (geralmente o Google).
      if (o.site?.trim()) {
        const site = o.site.trim()
        store.setSite(existente.id, site)
        existente.site = site
      }
      if (o.site2 !== undefined) {
        const site2 = o.site2.trim()
        store.setSite2(existente.id, site2)
        existente.site2 = site2 || undefined
      }
      if (o.abrirAoCriar&&!shuttingDown) motor.abrir([existente], { manterProxy: true, tempoAberto: o.tempoAberto, aoAcabar: o.aoAcabar ?? 'reabrir', recarregar: o.recarregar, cookies: o.cookies, tempoFechadoMinutos: o.tempoFechadoMinutos, tempoFechado: o.tempoFechado })
      pulados++
      prog.feitos = i + 1
      prog.pulados = pulados
      enviar('progresso-criacao', { ...prog })
      continue
    }
    try {
      const id = await nativeProfiles.criarPerfil(nome, { sistema: sistemas[i], etiqueta: o.etiqueta, proxy, region:o.region,catalog:o.catalog?{mode:'manual',id:reservations.shift()!.id,...(o.catalog.source==='expanded'?{source:'expanded' as const}:{})}:undefined, privacidade: o.privacidade, ajustesPrivacidade: o.ajustesPrivacidade })
      prog.criados = (prog.criados ?? 0) + 1
      if (o.modoProxy === 'lista' && proxy) marcarUsado(proxy)
      logOk('Criação', `${nome} criado (${sistemas[i]}${proxy ? `, proxy ${proxy.tipo}` : ', sem proxy'}).`)
      if (o.site && id) store.setSite(id, o.site)
      if (o.site2?.trim() && id) store.setSite2(id, o.site2.trim())
      if (o.abrirAoCriar && id&&!shuttingDown) {
        const novo = {
          id,
          nome,
          etiquetas: o.etiqueta ? [o.etiqueta] : [],
          plataforma: sistemas[i],
          proxyTexto: proxy ? proxyParaTexto(proxy) : undefined,
          site: o.site || undefined,
          site2: o.site2?.trim() || undefined
        }
        motor.perfis.push(novo)
        motor.abrir([novo], { manterProxy: true, tempoAberto: o.tempoAberto, aoAcabar: o.aoAcabar ?? 'reabrir', recarregar: o.recarregar, cookies: o.cookies, tempoFechadoMinutos: o.tempoFechadoMinutos, tempoFechado: o.tempoFechado }) // abre já, enquanto os próximos vão sendo criados
      }
    } catch (e: any) {
      prog.erros.push(`${nome}: ${e.message}`)
      logErro('Criação', `${nome} não foi criado: ${e.message}`)
    }
    prog.feitos = i + 1
    enviar('progresso-criacao', { ...prog })
  }
  prog.terminou = true
  prog.estado = prog.feitos === prog.total ? 'concluido' : 'interrompido'
  logInfo('Criação', `${prog.estado === 'concluido' ? 'Concluído' : 'Interrompido'}: ${prog.feitos} de ${prog.total} processados, ${prog.criados ?? 0} criados, ${prog.pulados ?? 0} reutilizados, ${prog.erros.length} perfis com erro.`)
  motor.perfis = await nativeProfiles.listarPerfis().catch(() => motor.perfis)
  return prog
}

// ---------- "+1 / Adicionar": cria perfis novos e já abre ----------
const LIMITE_PLANO = 100
let filaAdicionar: Promise<void> = Promise.resolve() // cliques seguidos entram em fila, sem misturar números

function proximoNumero(perfis: { nome: string }[], base: string): number {
  const re = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} (\\d+)$`)
  let maior = 0
  for (const p of perfis) {
    const m = p.nome.match(re)
    if (m) maior = Math.max(maior, Number(m[1]))
  }
  return maior + 1
}

// Pergunta na tela o que fazer quando os proxies acabam, e espera a resposta.
type RespostaProxies = 'resetar' | 'meu-ip' | 'cancelar'
let responderPergunta: ((r: RespostaProxies) => void) | null = null
function perguntarSobreProxies(info: { faltam: number; listaVazia: boolean }): Promise<RespostaProxies> {
  responderPergunta?.('cancelar')
  services.getWindow()?.show()
  enviar('pergunta-proxies', info)
  return new Promise((resolve) => (responderPergunta = resolve))
}

async function adicionarNovos(n: number) {
  if (!n || n < 1) return
  const m = store.modeloAdicionar
  const perfis = await nativeProfiles.listarPerfis()
  motor.perfis = perfis
  if (!Number.isInteger(n) || n<1 || n>LIMITE_PLANO) throw Error('Adicione de 1 a 100 perfis por lote.');
  const sistemas =
    m.sistema === 'sorteado'
      ? sortearSistemas(n, m.porcentagens ?? { windows: 100, macos: 0, linux: 0 })
      : Array(n).fill(m.sistema)
  const reservations=m.catalog?await (await import('../catalog-session')).reserveReferences('primary',m.catalog,n,'advanced'):[]
  let numero = proximoNumero(perfis, m.nomeBase)

  let usarMeuIp = false
  for (let i = 0; i < n; i++, numero++) {
    if(shuttingDown)return;
    // próximo proxy da lista que ainda não foi usado; se acabou, pergunta o que fazer
    let proxy: Proxy | null = null
    if (!usarMeuIp) {
      try {
        proxy = proximoNaoUsado()
      } catch (e: any) {
        const listaVazia = !(e instanceof ProxiesEsgotados)
        logAviso('Proxies', listaVazia ? 'A lista de proxies está vazia.' : 'Todos os proxies da lista já foram usados.')
        if(m.region?.mode==='proxy')throw Error('A rota obrigatória ficou indisponível. O lote foi interrompido.');
        const resposta = await perguntarSobreProxies({ faltam: n - i, listaVazia })
        logInfo('Proxies', `Você escolheu: ${{ resetar: 'resetar a lista', 'meu-ip': 'usar o seu IP', cancelar: 'cancelar' }[resposta]}.`)
        if (resposta === 'cancelar') {
          motor.avisar(i ? `Parei: ${i} criados, ${n - i} cancelados.` : 'Cancelado: nenhum perfil criado.')
          return
        }
        if (resposta === 'resetar') {
          repetirLista()
          proxy = proximoNaoUsado()
        } else {
          usarMeuIp = true
        }
      }
    }
    const nome = `${m.nomeBase} ${numero}`
    logInfo('Adicionar', `Criando ${nome} (${i + 1} de ${n}) ${proxy ? `com o proxy ${proxy.tipo}` : 'com o seu IP'}.`)
    motor.avisar(`Criando ${nome} (${i + 1} de ${n}) ${proxy ? `com o proxy ${proxy.tipo}` : 'com o seu IP (sem proxy)'}…`)
    try {
      const id = await nativeProfiles.criarPerfil(nome, { sistema: sistemas[i], etiqueta: m.etiqueta, proxy, region:m.region,catalog:m.catalog?{mode:'manual',id:reservations[i].id,...(m.catalog.source==='expanded'?{source:'expanded' as const}:{})}:undefined, privacidade: m.privacidade, ajustesPrivacidade: m.ajustesPrivacidade })
      if (m.site) store.setSite(id, m.site)
      if (m.site2?.trim()) store.setSite2(id, m.site2.trim())
      const novo = {
        id,
        nome,
        etiquetas: m.etiqueta ? [m.etiqueta] : [],
        plataforma: sistemas[i],
        proxyTexto: proxy ? proxyParaTexto(proxy) : undefined,
        site: m.site || undefined,
        site2: m.site2?.trim() || undefined
      }
      motor.perfis.push(novo)
      if(!shuttingDown)motor.abrir([novo], { manterProxy: true, tempoAberto: m.tempoAberto, aoAcabar: m.aoAcabar ?? 'reabrir', recarregar: m.recarregar, cookies: m.cookies, tempoFechadoMinutos: m.tempoFechadoMinutos, tempoFechado: m.tempoFechado })
    } catch (e: any) {
      logErro('Adicionar', `${nome} não foi criado: ${e.message}`)
      motor.avisar(`${nome}: ${e.message}`)
    }
  }
  motor.avisar(n === 1 ? 'Perfil criado e abrindo.' : `${n} perfis criados e abrindo.`)
}

// Ações que sempre rodam NESTE PC, mesmo no modo Principal.
const LOCAIS = new Set([
  'listarPredefinicoesLocais','salvarPredefinicoesLocais',
  'versao', 'edicao', 'estadoAtualizacao', 'verificarAtualizacao', 'atualizarAgora', 'estadoAtualizacaoOutro', 'atualizarOutroPc',
  'rede', 'salvarRede', 'procurarPcs', 'novoCodigo', 'salvarPcRemoto', 'removerPcRemoto', 'selecionarPcDestino',
  'listarFavoritosPerfis', 'salvarFavoritoPerfil', 'apagarFavoritoPerfil',
  'iniciarCriacaoNoPc', 'criacoesEmMassaEmAndamento', 'nomesPerfisNoPc',
  'sugestoes', 'adicionarSugestao', 'apagarSugestao', 'abrirPastaLogs',
  'exportarBackupLocal',
  'galeria', 'lerDaGaleria', 'apagarDaGaleria', 'abrirPastaGaleria', 'mostrarNaPasta',
  'hardwareLocal', 'hardwareTodos', 'diagnosticoRede',
  'listarLivesVps', 'testarLiveVps', 'salvarLiveVps', 'removerLiveVps',
  'obsConfig', 'salvarObsConfig', 'obsStatus', 'obsAbrir', 'obsCena', 'obsPrincipal', 'obsCanal', 'obsTodos', 'promptConfig', 'salvarPromptConfig', 'gerarPrompt'
])

async function executarLocal(nome: string, args: unknown[]) {
  const {name, args:validArgs}=validateCall(nome,args);
  if(shuttingDown||disposed)throw Error('O modo Avançado está encerrando. Aguarde.');
  const fn = advancedActionSet.has(name)&&Object.hasOwn(acoes,name) ? acoes[name] : undefined
  if (!fn) throw new Error(`Ação desconhecida: ${nome}`)
  const run=async()=>{
    const snapshot=PERSIST_ACTIONS.has(name)?snapshotStore():undefined;
    try{const value=await fn(...validArgs);if(snapshot)salvarAgora();return value;}
    catch(error){
      if(snapshot){restoreStore(snapshot);try{salvarAgora();}catch{logErro('Configuração','A gravação falhou; confira o armazenamento privado antes de encerrar.');}
        if(['salvarRede','salvarPcRemoto','removerPcRemoto','selecionarPcDestino','novoCodigo'].includes(name)){try{rede.aplicar(store.rede);}catch{rede.parar();}}
      }
      throw error;
    }
  };
  const result=PERSIST_ACTIONS.has(name)?persistTail.then(run,run):run();
  if(PERSIST_ACTIONS.has(name))persistTail=result.then(()=>undefined,()=>undefined);
  if(['criarEmMassa','apagarPerfis','alterarSitesEmMassa','substituir','substituirTodosComErro','reabrirTodosEmNovoSite'].includes(name)){profileMutations.add(result);void result.finally(()=>profileMutations.delete(result)).catch(()=>undefined);}
  return result
}

ipcMain.handle('advanced:call', async (event:IpcMainInvokeEvent, nome:unknown, input:unknown) => {
  trustedWindow(event);
  const {name,args}=validateCall(nome,input);
  return dispatch(name,args);
});

async function dispatch(nome:string,args:unknown[]) {
  if(shuttingDown||disposed)throw Error('O modo Avançado está encerrando. Aguarde.');
  if(!advancedActionSet.has(nome))throw Error('Ação desconhecida.');
  if (!rede.repassando || LOCAIS.has(nome)) return executarLocal(nome, args)
  // desconectado: as telas ainda abrem (para você conseguir arrumar a conexão), mas nada roda aqui
  if (!rede.conectado && (nome === 'obterConfig' || nome === 'estado')) return executarLocal(nome, args)
  if (nome === 'logs') {
    const daqui = todosOsLogs()
    const doOutro = await rede.chamar('logs', []).then((l) => marcarRemotos(l as EntradaLog[])).catch(() => [])
    return [...daqui, ...doOutro]
  }
  if (nome === 'limparLogs') {
    limparLogs()
    return rede.chamar('limparLogs', []).catch(() => undefined)
  }
  return rede.chamar(nome, args)
}

// ---------- dois PCs ----------
rede = new RedeCentral({
  versao: app.getVersion(),
  edicao: EDICAO,
  executar: async (name,args) => {
    if(REMOTE_DENIED.has(name))throw Error('Esta configuração exige ação neste computador.');
    return executarLocal(name,args);
  },
  aoMudarStatus: (s) => enviarTela('rede', s),
  aoEvento: (canal, dado) => {
    if (canal === 'progresso-criacao-destino') {
      const r = dado as { pcId: string; progresso: ProgressoCriacao }
      atualizarCriacaoRemota(r.pcId, r.progresso)
      return
    }
    // a atualização do secundário NÃO pode aparecer como se fosse a deste PC (era o "bug" de só atualizar depois do secundário)
    if (canal === 'atualizacao') return enviarTela('atualizacao-outro', dado)
    enviarTela(canal, canal === 'logs' ? marcarRemotos(dado as EntradaLog[]) : dado)
    if (canal === 'ia-trabalho') guardarResultado(dado as TrabalhoIA, (n, a) => rede.chamar(n, a))
  },
  log: (nivel, texto) => {
    const f = { info: logInfo, ok: logOk, aviso: logAviso, erro: logErro }[nivel]
    f('Rede', texto)
  }
})

Object.assign(acoes, {
  // Inicio de lote nao bloqueante, atrelado diretamente ao PC indicado.
  // Não altera o destino selecionado no Ao vivo/Janelas e permite dois lotes em paralelo.
  criacoesEmMassaEmAndamento: () => [...criacoesRemotas.values()],
  nomesPerfisNoPc: async (pcId: string) => {
    const perfis = await rede.chamarNoPc(pcId, 'listarPerfis', [], 30_000) as { nome: string }[]
    return perfis.map((p) => p.nome)
  },
  iniciarCriacaoNoPc: (pcId: string, o: OpcoesCriacaoMassa) => {
    if (rede.papel !== 'principal') throw new Error('Escolha de PC disponível apenas no modo principal.')
    const pc = rede.status.pcs?.find((x) => x.id === pcId)
    if (!pc?.conectado) throw new Error('O computador selecionado está desconectado.')
    if (criacoesRemotas.get(pcId) && !criacoesRemotas.get(pcId)!.progresso.terminou)
      throw new Error('Já existe uma criação em massa executando neste computador.')
    const inicial: ProgressoCriacao = { feitos: 0, total: o.quantidade, erros: [], criados: 0, estado: 'preparando', terminou: false }
    criacoesRemotas.set(pcId, { pcId, pcNome: pc.apelido || pc.nome, progresso: inicial, iniciadoEm: Date.now() })
    enviarTela('criacoes-remotas', [...criacoesRemotas.values()])
    // Cada promessa usa a instância fixa do WebSocket do PC escolhido.
    void rede.chamarNoPc(pcId, 'criarEmMassa', [o], 2 * 60 * 60_000).then((valor) => {
      atualizarCriacaoRemota(pcId, valor as ProgressoCriacao)
      logOk('Criação', `Lote concluído em ${pc.apelido || pc.nome}.`)
    }).catch((e) => {
      const ultimo = criacoesRemotas.get(pcId)?.progresso ?? inicial
      atualizarCriacaoRemota(pcId, { ...ultimo, terminou: true, estado: 'interrompido', erroLote: String(e?.message ?? e) })
      logErro('Criação', `Falha no PC ${pc.apelido || pc.nome}: ${String(e?.message ?? e)}`)
    })
    return { pcId, iniciado: true }
  },
  // Monitora simultaneamente este PC e todos os secundários cadastrados.
  // Mantém os campos antigos para compatibilidade com telas que ainda os utilizem.
  hardwareLocal: () => lerHardware(),
  hardwareTodos: async () => {
    const [este, remotos] = await Promise.all([lerHardware(), rede.hardwareRemotos()])
    const outro = remotos.find((pc) => pc.ativo)?.dados ?? null
    return { este, outro, remotos, papel: rede.status.papel }
  },

  // galeria (fica neste PC)
  galeria: () => galeria.listarGaleria(),
  lerDaGaleria: (arquivo: string) => galeria.lerDaGaleria(arquivo),
  apagarDaGaleria: (arquivo: string) => galeria.apagarDaGaleria(arquivo),
  abrirPastaGaleria: () => galeria.abrirPastaGaleria(),
  mostrarNaPasta: (arquivo: string) => galeria.mostrarNaPasta(arquivo),

  edicao: () => EDICAO,
  rede: () => rede.status,
  salvarRede: (parcial: Partial<ConfigRede>) => {
    const atual = rede.config
    const nova = { ...atual, ...parcial }
    // Mantém o formulário legado de ligação funcionando sem apagar os outros PCs.
    if (nova.papel === 'principal' && parcial.endereco && parcial.codigo && (nova.remotos?.length ?? 0) > 0) {
      const id = nova.alvoAtivoId ?? nova.remotos![0].id
      nova.remotos = nova.remotos!.map((p) => p.id === id ? { ...p, endereco: parcial.endereco!, codigo: parcial.codigo! } : p)
    }
    rede.aplicar(nova)
    store.rede = rede.config
    return rede.status
  },
  salvarPcRemoto: (info: import('../../shared/advanced/types').PcRemotoConfig) => {
    const s = rede.salvarRemoto(info)
    store.rede = rede.config
    return s
  },
  removerPcRemoto: (id: string) => {
    const s = rede.removerRemoto(id)
    store.rede = rede.config
    return s
  },
  selecionarPcDestino: (id: string) => {
    const s = rede.selecionarAlvo(id)
    store.rede = rede.config
    return s
  },
  procurarPcs: () => procurarNaRede(),
  novoCodigo: () => {
    const c = rede.novoCodigo()
    store.rede = { ...store.rede, meuCodigo: c }
    logInfo('Rede', 'Novo código de pareamento gerado. O PC principal precisa digitar o novo código.')
    return rede.status
  }
})


iniciarLog(novas=>enviar('logs',novas));
store.reconhecerOperacoes();
galeria.ativarProtocolo();
Object.assign(acoes,acoesObs(enviarTela));
registrarIA(acoes,enviar);
Object.assign(acoes,{
  promptConfig:()=>promptService.lerConfigPrompt(),
  salvarPromptConfig:(value:any)=>promptService.salvarConfigPrompt(value),
  gerarPrompt:async(value:any)=>{
    if(promptService.lerConfigPrompt().motor==='claude')return promptService.gerarComClaude(value);
    if(rede.repassando)return rede.chamar('iaPromptLocal',[value],5*60_000);
    return acoes.iaPromptLocal(value);
  }
});
if(!store.rede.meuCodigo)store.rede={...store.rede,meuCodigo:novoCodigo()};
rede.aplicar(store.rede);
motor.on('estado',state=>{
  enviar('estado',state);
  if(!shuttingDown&&store.ia.autoDesligar!==false){const active=state.navegadores.length+(state.fila??0)>0;void(active?desligarIA('navegadores'):Promise.resolve(ligarIA('navegadores'))).catch(e=>logAviso('IA',String(e instanceof Error?e.message:e)));}
});
const stopUpdate=services.updater?.onChange(()=>{enviarTela('atualizacao',estadoAtualizacao());rede.transmitir('atualizacao',estadoAtualizacao());});
logInfo('Programa',`Modo Avançado do Studio ${app.getVersion()} pronto.`);
return {
  prepareShutdown(){
    if(preparing)return preparing;
    previousPause=motor.estado().pausado;previousIA=suspensionState();
    shuttingDown=true;
    clearTimeout(timerCiclo);cicloProgramado=null;responderPergunta?.('cancelar');responderPergunta=null;
    motor.pausar();
    preparing=(async()=>{await desligarIA('manual');await Promise.allSettled([...profileMutations,filaAdicionar,persistTail]);await motor.encerrarCiclo();salvarAgora();})();
    return preparing;
  },
  async finalizeShutdown(){
    if(finalized)return;
    if(!shuttingDown)throw Error('Conclua o encerramento antes da limpeza programada.');
    if(store.config.apagarAoSair){
      const tag=store.config.etiquetaApagarAoSair?.trim();
      if(!tag)throw Error('A limpeza automática exige uma etiqueta exata do modo Avançado. Nenhum perfil foi excluído.');
      const candidates=(await nativeProfiles.listarPerfis()).filter(p=>p.etiquetas.includes(tag));
      let removed=0;
      for(const profile of candidates){try{await nativeProfiles.apagarPerfil(profile.id);removed++;}catch{throw Error(`Limpeza do Avançado incompleta: ${removed} de ${candidates.length} perfis da etiqueta foram removidos. A exclusão seguinte não terminou e pode precisar de recuperação; os ${candidates.length-removed-1} perfis ainda não processados foram preservados.`);}}
      logInfo('Limpeza',`${removed} perfis do modo Avançado removidos pela etiqueta configurada.`);
    }
    salvarAgora();finalized=true;
  },
  resumeAfterCancelledQuit(){if(disposed||!shuttingDown)return;shuttingDown=false;preparing=null;finalized=false;restoreSuspensionState(previousIA);if(!previousPause)motor.retomar();motor.avisar('Encerramento cancelado. As tarefas já encerradas ficam paradas; retome-as quando quiser.');},
  async dispose(){
    if(disposed)return;
    clearTimeout(timerCiclo);responderPergunta?.('cancelar');responderPergunta=null;
    motor.dispose();
    await disposeIA();disposeObs();rede.parar();salvarAgora();disposeLog();cancelPendingStoreSave();stopUpdate?.();ipcMain.removeHandler('advanced:call');disposed=true;
  },
  // Hook used by integration tests; caller still only reaches this Advanced environment.
  execute:(name:string,args:unknown[])=>executarLocal(name,args),
  get keepRunningWhenHidden(){return store.config.fecharTodosAoSair===false;},
  get actions(){return Object.keys(acoes).sort();}
};
}catch(error){
  motor?.dispose();rede?.parar();disposeObs();void disposeIA().catch(()=>undefined);disposeLog();cancelPendingStoreSave();ipcMain.removeHandler('advanced:call');throw error;
}
}
