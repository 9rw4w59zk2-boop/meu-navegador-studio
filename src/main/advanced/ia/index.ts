// IA (edição Completa): fila de trabalhos do ComfyUI.
// Roda no PC que tem o ComfyUI (o secundário). O PC principal só pede e recebe o resultado.
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import {advancedDataDir} from '../runtime'
import {readPrivateJson,writePrivateJson} from '../private-json'
import type { FluxoIA, ModeloIA, OpcoesGerar, PedidoPrompt, ResumoFluxo, StatusIA, TrabalhoIA } from '../../../shared/advanced/types'
import { logErro, logInfo, logOk } from '../log'
import { store } from '../store'
import * as comfy from './comfy'
import { gerarLocal } from './prompt'
import { aplicar, BASICO_ID, descreverModelo, detectarCampos, fluxoBasico, fluxosProntos, opcoes, padroesDoFluxo, validarFluxo } from './fluxos'

interface Trabalho {
  info: TrabalhoIA
  opcoes: OpcoesGerar
  arquivos?: comfy.ArquivoGerado[]
  cancelar: AbortController
  target?:comfy.ComfyConnection
  fluxo?:FluxoIA
}

const trabalhos = new Map<string, Trabalho>()
const fila: string[] = []
let generation=0;
let rodando = false
let processPromise:Promise<void>|undefined;
let timerLimpeza:NodeJS.Timeout|undefined;
const prompts=new Set<AbortController>();
const promptTasks=new Set<Promise<unknown>>();
const historyFile=()=>path.join(advancedDataDir(),'ia-jobs.private');
function persist(){writePrivateJson(historyFile(),[...trabalhos.values()].slice(-200).map(t=>({info:t.info,arquivos:t.arquivos,target:t.target})));}
let status: StatusIA = { conectado: false }
// IA desligada (para os navegadores terem o PC todo): não aceita trabalhos e tira os modelos da memória
let desligada: StatusIA['desligada'] = undefined
const comDesligar = (st: StatusIA): StatusIA => ({ ...st, desligada, autoDesligar: store.ia.autoDesligar ?? true })

export async function desligarIA(motivo: 'manual' | 'navegadores') {
  if(desligada==='manual'&&motivo==='navegadores')return;
  desligada=motivo;
  for(const t of trabalhos.values()){
    if(t.info.status==='na-fila')mudar(t,{status:'cancelado',etapa:'Cancelado antes do envio ao ComfyUI',terminouEm:Date.now()});
    if(t.info.status==='gerando')t.cancelar.abort();
  }
  for(const controller of prompts)controller.abort();
  fila.length=0;
  await Promise.allSettled([...promptTasks,...(processPromise?[processPromise]:[])]);
  avisar('ia-status',comDesligar(status));
}
export const suspensionState=()=>desligada;
export function restoreSuspensionState(previous:StatusIA['desligada']){desligada=previous;avisar('ia-status',comDesligar(status));}
export async function disposeIA(){
  generation++;
  await desligarIA('manual');clearInterval(timerLimpeza);timerLimpeza=undefined;avisar=()=>undefined;cacheInfo=null;
}

export function ligarIA(motivo?: 'manual' | 'navegadores') {
  // a volta automática (navegadores fecharam) não religa o que você desligou na mão
  if (!desligada || (motivo === 'navegadores' && desligada === 'manual')) return
  desligada = undefined
  logOk('IA', 'IA ligada de novo.')
  avisar('ia-status', comDesligar(status))
}
let avisar: (canal: string, dado: unknown) => void = () => undefined

const resumo = (f: FluxoIA): ResumoFluxo => {
  const { grafo: _g, ...r } = f
  return { ...r, padroes: padroesDoFluxo(f) }
}

// O que está instalado no ComfyUI (guardado por 5 minutos para não pedir toda hora).
let cacheInfo: { quando: number; info: Record<string, any> } | null = null
async function infoInstalada(): Promise<Record<string, any>> {
  if (cacheInfo && Date.now() - cacheInfo.quando < 5 * 60_000) return cacheInfo.info
  const st = status.conectado ? status : await conectar()
  if (!st.conectado || !st.endereco) return {}
  try {
    cacheInfo = { quando: Date.now(), info: await comfy.infoNos(st.endereco) }
  } catch {
    return cacheInfo?.info ?? {}
  }
  return cacheInfo.info
}

// Fluxos disponíveis: os prontos (conforme os modelos instalados), o básico (se houver checkpoints) e os importados.
async function todosOsFluxos(): Promise<FluxoIA[]> {
  const info = await infoInstalada()
  // o fluxo básico só aparece se houver checkpoint de IMAGEM (ex.: não conta o LTX, que é de vídeo)
  const temCheckpoint = opcoes(info, 'CheckpointLoaderSimple', 'ckpt_name').some((f) => descreverModelo(f, 'checkpoints').categoria === 'imagem')
  return [...fluxosProntos(info), ...(temCheckpoint ? [fluxoBasico()] : []), ...store.ia.fluxos]
}

function mudar(t: Trabalho, p: Partial<TrabalhoIA>) {
  t.info = { ...t.info, ...p }
  avisar('ia-trabalho', t.info)
  persist()
}

async function conectar(endereco?: string, token?:string): Promise<StatusIA> {
  const current=generation;
  try {
    const selected=endereco?.trim()||store.ia.endereco||undefined;
    if(token!==undefined){
      if(typeof token!=='string'||token.length>8192||/[\r\n]/.test(token))throw Error('Token ComfyUI inválido.');
      if(!selected&&token)throw Error('Informe o endereço antes de salvar um token.');
      store.ia={...store.ia,token:token||undefined,tokenOrigin:selected?comfy.normalizeAddress(selected):undefined};
    }
    const i=await comfy.encontrar(selected);
    if(current!==generation)return comDesligar(status);
    status={conectado:true,...i,authenticated:!!comfy.snapshotConnection(i.endereco).token};
    store.ia={...store.ia,endereco:i.endereco};cacheInfo=null;
  } catch(e:any){if(current!==generation)return comDesligar(status);status={conectado:false,endereco:endereco||store.ia.endereco,erro:e.message};}
  avisar('ia-status',comDesligar(status));return comDesligar(status);
}

async function processar() {
  if (rodando) return
  rodando = true
  try {
    while (fila.length) {
      const id = fila.shift()!
      const t = trabalhos.get(id)
      if (!t || t.info.status === 'cancelado') continue
      await rodar(t)
    }
  } finally {
    rodando = false
  }
}

async function rodar(t: Trabalho) {
  try {
    const fluxo = t.fluxo??(await todosOsFluxos()).find((f) => f.id === t.opcoes.fluxoId)
    if (!fluxo) throw new Error('Esse fluxo não existe mais.')
    if (fluxo.id === BASICO_ID && !t.opcoes.modelo) throw new Error('Escolha um modelo para o fluxo básico.')
    if(t.cancelar.signal.aborted)throw Error('Cancelado.');
    const target=t.target;if(!target)throw Error('Conexão do trabalho indisponível.');
    mudar(t, { status: 'gerando', etapa: 'Preparando…', porcentagem: undefined })

    const imagensNoComfy: string[] = []
    const entradas = t.opcoes.imagens ?? []
    if (entradas.length < fluxo.campos.imagem.length) throw new Error(`Esse fluxo precisa de ${fluxo.campos.imagem.length} imagem(ns).`)
    for (const [k, img] of entradas.entries()) {
      mudar(t, { etapa: entradas.length > 1 ? `Enviando a imagem ${k + 1}…` : 'Enviando a imagem…' })
      const ext = (img.nome.match(/\.(png|jpe?g|webp)$/i)?.[0] ?? '.png').toLowerCase()
      imagensNoComfy.push(await comfy.subirImagem(target, `gerenciador-${t.info.id.slice(0, 8)}-${k + 1}${ext}`, Buffer.from(img.base64, 'base64')))
    }
    const grafo = aplicar(fluxo, { ...t.opcoes, imagensNoComfy })
    logInfo('IA', `${fluxo.tipo === 'video' ? 'Animando' : 'Gerando'} com "${fluxo.nome}"`)
    const inicio = Date.now()
    const arquivos = await comfy.executar(target, grafo, (p) => mudar(t, p), t.cancelar.signal)
    t.arquivos = arquivos
    t.opcoes.imagens = undefined // libera memória
    mudar(t, { status: 'pronto', etapa: 'Pronto', porcentagem: 100, terminouEm: Date.now(), arquivos: arquivos.map((a) => ({ nome: a.nome, midia: a.midia })) })
    logOk('IA', `Pronto em ${Math.round((Date.now() - inicio) / 1000)}s: ${arquivos.length} arquivo(s).`)
  } catch (e: any) {
    const cancelado = t.cancelar.signal.aborted||/Cancelado/.test(e.message)
    mudar(t, { status: cancelado ? 'cancelado' : 'erro', erro: cancelado ? undefined : e.message, etapa: cancelado ? e.message : 'Erro', terminouEm: Date.now() })
    if (!cancelado) {
      logErro('IA', e.message)
      if (/conex|ComfyUI não|Não encontrei/i.test(e.message)) status = { ...status, conectado: false }
    }
  }
}

export function registrarIA(acoes: Record<string, (...a: any[]) => unknown>, enviar: (canal: string, dado: unknown) => void) {
  avisar = enviar;
  comfy.configureCredentials(base=>store.ia.tokenOrigin===base?store.ia.token:undefined);
  const saved=readPrivateJson<any[]>(historyFile(),[]);
  if(!Array.isArray(saved))throw Error('Histórico privado de IA inválido.');
  for(const item of saved.slice(-200)){
    if(!item?.info?.id||typeof item.info.id!=='string')continue;
    const info={...item.info};
    if(info.status==='na-fila'||info.status==='gerando'){info.status='erro';info.etapa='Interrompido antes do encerramento. Confira o ComfyUI antes de reenviar.';info.terminouEm=Date.now();}
    trabalhos.set(info.id,{info,arquivos:item.arquivos,target:item.target,cancelar:new AbortController(),opcoes:{fluxoId:'',prompt:info.prompt??''}});
  }
  timerLimpeza=setInterval(()=>{const limit=Date.now()-7*86400_000;for(const[id,t]of trabalhos)if(t.info.terminouEm&&t.info.terminouEm<limit)trabalhos.delete(id);persist();},10*60_000);timerLimpeza.unref();
  conectar().catch(() => undefined)

  Object.assign(acoes, {
    iaStatus: () => comDesligar(status),
    iaDesligar: () => desligarIA('manual'),
    iaLigar: () => ligarIA('manual'),
    iaAutoDesligar: (v: boolean) => {
      store.ia = { ...store.ia, autoDesligar: v }
      avisar('ia-status', comDesligar(status))
    },
    iaConectar: (endereco?: string, token?:string) => conectar(endereco,token),

    iaModelos: async (): Promise<ModeloIA[]> => {
      const st = status.conectado ? status : await conectar()
      if (!st.conectado || !st.endereco) throw new Error(st.erro ?? 'ComfyUI não encontrado.')
      const porPasta = await comfy.listarModelos(st.endereco)
      const lista: ModeloIA[] = []
      for (const [pasta, arquivos] of Object.entries(porPasta))
        for (const arquivo of arquivos ?? []) lista.push({ arquivo, pasta, ...descreverModelo(arquivo, pasta) })
      return lista
    },

    iaFluxos: async (): Promise<ResumoFluxo[]> => (await todosOsFluxos()).map(resumo),

    iaImportarFluxo: (o: { nome: string; tipo: 'imagem' | 'video'; json: string }): ResumoFluxo => {
      if(!o||typeof o.nome!=='string'||o.nome.length>120||!['imagem','video'].includes(o.tipo)||typeof o.json!=='string'||Buffer.byteLength(o.json)>2*1024*1024)throw Error('Fluxo inválido (limite de 2 MiB).');
      let dados: any
      try {
        dados = JSON.parse(o.json)
      } catch {
        throw new Error('Esse arquivo não é um .json válido.')
      }
      const grafo = validarFluxo(dados)
      const campos = detectarCampos(grafo)
      if (!campos.prompt.length && !campos.imagem.length) throw new Error('Não achei onde fica o prompt nem a imagem de entrada nesse fluxo.')
      if (o.tipo === 'video' && !campos.imagem.length) throw new Error('Para animar, o fluxo precisa de um nó "Load Image" (a imagem que vai ganhar movimento).')
      const f: FluxoIA = { id: randomUUID(), nome: o.nome.trim() || 'Meu fluxo', tipo: o.tipo, grafo, campos }
      store.ia = { ...store.ia, fluxos: [...store.ia.fluxos, f] }
      logOk('IA', `Fluxo "${f.nome}" importado (${o.tipo === 'video' ? 'animar' : 'imagem'}).`)
      return resumo(f)
    },

    iaApagarFluxo: (id: string) => {
      store.ia = { ...store.ia, fluxos: store.ia.fluxos.filter((f) => f.id !== id) }
    },

    iaGerar: async (o: OpcoesGerar): Promise<TrabalhoIA> => {
      validarOpcoes(o);
      if(fila.length>=100)throw Error('A fila do Studio já tem 100 trabalhos.');
      const fluxo = (await todosOsFluxos()).find((f) => f.id === o.fluxoId)
      if (desligada) throw new Error(desligada === 'navegadores' ? 'A IA está desligada porque há navegadores abertos (para não pesar o PC). Feche os navegadores ou ligue a IA.' : 'A IA está desligada. Clique em "Ligar a IA" para usar.')
      if (!fluxo) throw new Error('Esse fluxo não está disponível. Confira se o ComfyUI está aberto.')
      if (fluxo.campos.prompt.length && !o.prompt?.trim()) throw new Error('Escreva o prompt.')
      if ((o.imagens?.length ?? 0) < fluxo.campos.imagem.length) throw new Error(`Escolha ${fluxo.campos.imagem.length === 1 ? 'a imagem' : `as ${fluxo.campos.imagem.length} imagens`}.`)
      const t: Trabalho = {
        opcoes:structuredClone(o),
        fluxo:structuredClone(fluxo),
        target:comfy.snapshotConnection(status.endereco||store.ia.endereco),
        cancelar: new AbortController(),
        info: { id: randomUUID(), tipo: fluxo.tipo, fluxoNome: fluxo.nome, prompt: o.prompt ?? '', status: 'na-fila', etapa: 'Na fila', criadoEm: Date.now() }
      }
      trabalhos.set(t.info.id, t)
      fila.push(t.info.id)
      avisar('ia-trabalho', t.info)
  persist()
      if(!rodando)processPromise=processar()
      return t.info
    },

    // gerador de prompt grátis (roda no ComfyUI deste PC)
    iaPromptLocal: async (p: PedidoPrompt) => {
      if (desligada) throw new Error('A IA do PC secundário está desligada (navegadores abertos). Ligue a IA ou use o Claude no gerador de prompt.')
      const st = status.conectado ? status : await conectar()
      if (!st.conectado || !st.endereco) throw new Error(st.erro ?? 'ComfyUI não encontrado.')
      const controller=new AbortController();prompts.add(controller);
      const task=gerarLocal(comfy.snapshotConnection(st.endereco),await infoInstalada(),p,controller.signal);promptTasks.add(task);
      try{return await task;}finally{prompts.delete(controller);promptTasks.delete(task);}
    },

    iaTrabalhos: (): TrabalhoIA[] => [...trabalhos.values()].map((t) => t.info).sort((a, b) => b.criadoEm - a.criadoEm),

    iaCancelar: (id: string) => {
      const t = trabalhos.get(id)
      if (!t) return
      if (t.info.status === 'na-fila') mudar(t, { status: 'cancelado', etapa: 'Cancelado' })
      else if (t.info.status === 'gerando') t.cancelar.abort()
    },

    // o PC principal busca o resultado pronto para guardar na galeria dele
    iaBaixarResultado: async (id: string) => {
      const t = trabalhos.get(id)
      if (!t?.arquivos || !t.target) throw new Error('Resultado não encontrado.')
      const lista: { nome: string; midia: 'imagem' | 'video'; base64: string }[] = []
      for (const a of t.arquivos) lista.push({ nome: a.nome, midia: a.midia, base64: (await comfy.baixarArquivo(t.target, a)).toString('base64') })
      return { trabalho: t.info, arquivos: lista }
    }
  })
}



function validarOpcoes(o:OpcoesGerar){
  if(!o||typeof o!=='object'||typeof o.fluxoId!=='string'||o.fluxoId.length>128||typeof o.prompt!=='string'||o.prompt.length>30000||typeof(o.negativo??'')!=='string'||(o.negativo?.length??0)>30000)throw Error('Opções de geração inválidas.');
  const limits:Record<string,[number,number]>={largura:[64,8192],altura:[64,8192],quantidade:[1,16],passos:[1,200],cfg:[0,100],quadros:[1,4000],segundos:[0.1,120],fps:[1,120],semente:[0,Number.MAX_SAFE_INTEGER]};
  for(const[key,[min,max]]of Object.entries(limits)){const value=(o as any)[key];if(value!==undefined&&(!Number.isFinite(value)||value<min||value>max))throw Error(`Valor inválido para ${key}.`);}
  if(o.imagens){if(!Array.isArray(o.imagens)||o.imagens.length>8)throw Error('Até oito imagens por trabalho.');let total=0;for(const image of o.imagens){if(typeof image.nome!=='string'||image.nome.length>256||typeof image.base64!=='string'||!/^[A-Za-z0-9+/]*={0,2}$/.test(image.base64))throw Error('Imagem inválida.');total+=image.base64.length;if(image.base64.length>35*1024*1024)throw Error('Imagem excede 25 MiB.');}if(total>100*1024*1024)throw Error('As imagens excedem o limite de envio.');}
}
