import {proxyUri} from '../../shared/proxy'
// Proxies: leitura da lista, teste, distribuição entre perfis e contador de uso.
import https from 'node:https'
import {proxyRegionSummary} from '../proxy-region-summary'
import { randomUUID } from 'node:crypto'
import { HttpsProxyAgent } from 'https-proxy-agent'
import { SocksProxyAgent } from 'socks-proxy-agent'
import type { Proxy, ResultadoTesteProxy, TipoProxy } from '../../shared/advanced/types'
import { store } from './store'
import {parseProxyLine} from '../proxy-paste'

// Aceita: host:porta | host:porta:usuario:senha | usuario:senha@host:porta | tipo://usuario:senha@host:porta
export function lerLinha(linha:string,tipoPadrao:TipoProxy):Proxy|null {
  const t=linha.trim();if(!t||t.startsWith('#'))return null;
  const {summary,credentials}=parseProxyLine(t);
  return {id:randomUUID(),tipo:summary.scheme??tipoPadrao,host:summary.host.replace(/^\[|\]$/g,''),porta:summary.port,usuario:credentials?.username,senha:credentials?.password,usos:0};
}
export function lerLista(texto:string,tipoPadrao:TipoProxy):Proxy[]{
  if(texto.length>1024*1024)throw Error('Lista de proxies excedeu 1 MiB.');
  const result:Proxy[]=[];for(const[line,value]of texto.split(/\r?\n/).entries()){try{const p=lerLinha(value,tipoPadrao);if(p)result.push(p);}catch{throw Error(`Proxy inválido na linha ${line+1}; nenhum item foi importado.`);}}
  if(result.length>10000)throw Error('Importe até 10 mil proxies por vez.');return result;
}

export function proxyParaTexto(p: Proxy): string {
  return proxyUri({scheme: p.tipo, host: p.host, port: p.porta})
}

function urlDoProxy(p: Proxy): string {
  const cred = p.usuario ? `${encodeURIComponent(p.usuario)}:${encodeURIComponent(p.senha ?? '')}@` : ''
  const esquema = p.tipo === 'socks5' ? 'socks5h' : p.tipo
  return `${esquema}://${cred}${p.host.includes(':')?'['+p.host+']':p.host}:${p.porta}`
}

export function testarProxy(p: Proxy, tempoLimite = 12000): Promise<ResultadoTesteProxy> {
  const agent = p.tipo === 'socks5' ? new SocksProxyAgent(urlDoProxy(p)) : new HttpsProxyAgent(urlDoProxy(p))
  const inicio = Date.now()
  return new Promise((resolve) => {
    let finalizado = false
    const fim = (r: Omit<ResultadoTesteProxy, 'quando'>) => {
      if (finalizado) return
      finalizado = true
      resolve({ ...r, quando: Date.now() })
    }
    const req = https.get('https://ipwho.is/', { agent, timeout: tempoLimite }, (res) => {
      let corpo = ''
      res.on('data', (c) => {corpo += c;if(corpo.length>65536){req.destroy();fim({ok:false,erro:'Resposta muito grande',categoria:'resposta'});}})
      res.on('end', () => {
        const httpStatus = res.statusCode ?? 0
        if (httpStatus !== 200) {
          fim({ ok: false, erro: httpStatus === 407 ? 'Autenticação do proxy recusada' : `HTTP ${httpStatus} no teste`, categoria: httpStatus === 407 ? 'autenticacao' : 'http', httpStatus, ms: Date.now() - inicio })
          return
        }
        try {
          const j = JSON.parse(corpo)
          fim({ok:true,...proxyRegionSummary(j),ms:Date.now()-inicio,categoria:'ok',httpStatus})
        } catch {
          fim({ ok: false, erro: 'Resposta inesperada do teste', categoria: 'resposta' })
        }
      })
    })
    req.on('timeout', () => {
      req.destroy()
      fim({ ok: false, erro: 'Tempo esgotado', categoria: 'tempo', ms: Date.now() - inicio })
    })
    req.on('error', (e: any) => {
      const msg = String(e?.message ?? e)
      let erro = 'Proxy inacessível ou conexão indisponível'
      let categoria: NonNullable<ResultadoTesteProxy['categoria']> = 'conexao'
      if (/407|auth|credentials/i.test(msg)) { erro = 'Usuário ou senha do proxy incorretos'; categoria = 'autenticacao' }
      else if (/ENOTFOUND|EAI_AGAIN/i.test(msg)) { erro = 'DNS do proxy não encontrado'; categoria = 'dns' }
      else if (/TIMEOUT|ETIMEDOUT/i.test(msg)) { erro = 'Proxy demorou a responder'; categoria = 'tempo' }
      else if (/ECONNREFUSED/i.test(msg)) erro = 'Proxy recusou a conexão'
      else if (/ECONNRESET|EPIPE/i.test(msg)) erro = 'Conexão encerrada no teste'
      fim({ ok: false, erro, categoria, ms: Date.now() - inicio })
    })
  })
}

export async function testarVarios(lista: Proxy[], simultaneos = 10, aoTerminarUm?: (p: Proxy) => void) {
  const fila = [...lista]
  async function trabalhador() {
    for (;;) {
      const p = fila.shift()
      if (!p) return
      p.ultimoTeste = await testarProxy(p)
      if (store.config.recursosExtras?.historicoTestesProxy) {
        p.historicoTestes = [...(p.historicoTestes ?? []), p.ultimoTeste].slice(-20)
      }
      aoTerminarUm?.(p)
    }
  }
  await Promise.all(Array.from({ length: Math.min(simultaneos, lista.length) }, trabalhador))
  return lista
}

// ---------- Distribuição ----------

export class ProxiesEsgotados extends Error {
  constructor() {
    super('Todos os proxies já foram usados. Aperte "Repetir" para liberar a lista.')
  }
}

export function proximoProxy(): Proxy {
  const lista = store.proxies
  if (lista.length === 0) throw new Error('A lista de proxies está vazia (aba Proxies).')
  const modo = store.config.modoDistribuicao
  let escolhido: Proxy

  if (modo === 'sequencia') {
    escolhido = lista[store.ponteiroSequencia % lista.length]
    store.ponteiroSequencia = store.ponteiroSequencia + 1
  } else if (modo === 'sorteado') {
    escolhido = lista[Math.floor(Math.random() * lista.length)]
  } else {
    const usados = new Set(store.usadosNaRodada)
    const livres = lista.filter((p) => !usados.has(p.id))
    if (livres.length === 0) throw new ProxiesEsgotados()
    escolhido = modo === 'sem-repetir' ? livres[0] : livres[Math.floor(Math.random() * livres.length)]
    store.usadosNaRodada = [...store.usadosNaRodada, escolhido.id]
  }

  escolhido.usos += 1
  if (store.config.recursosExtras?.validadeProxyInformativa && !escolhido.primeiroUsoEm) escolhido.primeiroUsoEm = Date.now()
  store.setProxies(lista)
  return escolhido
}

// Identifica o mesmo proxy mesmo que ele tenha sido colado de novo.
export const chaveProxy = (p: Proxy) => `${p.tipo}:${p.host.toLowerCase()}:${p.porta}:${p.usuario ?? ''}`

// Junta proxies colados (ex.: na criação em massa) à lista salva, sem duplicar.
// Devolve os proxies da lista salva correspondentes, na mesma ordem.
export function mesclarNaLista(novos: Proxy[]): Proxy[] {
  const lista = store.proxies
  // O mesmo gateway e usuário podem rotear sessões diferentes pela senha.
  const rotas = new Map<string, Map<Proxy['senha'], Proxy>>()
  function indexar(p: Proxy) {
    const chave = chaveProxy(p)
    let sessoes = rotas.get(chave)
    if (!sessoes) {
      sessoes = new Map()
      rotas.set(chave, sessoes)
    }
    sessoes.set(p.senha, p)
  }
  for (const p of lista) indexar(p)
  const resultado = novos.map((p) => {
    const existente = rotas.get(chaveProxy(p))?.get(p.senha)
    if (existente) return existente
    lista.push(p)
    indexar(p)
    return p
  })
  store.setProxies(lista)
  return resultado
}

// Marca o proxy como usado nesta rodada e soma no contador.
export function marcarUsado(p: Proxy) {
  if (!store.usadosNaRodada.includes(p.id)) store.usadosNaRodada = [...store.usadosNaRodada, p.id]
  p.usos += 1
  if (store.config.recursosExtras?.validadeProxyInformativa && !p.primeiroUsoEm) p.primeiroUsoEm = Date.now()
  store.setProxies(store.proxies)
}

// Próximo proxy da lista (na ordem) que ainda não foi usado nesta rodada.
export function proximoNaoUsado(): Proxy {
  const lista = store.proxies
  if (lista.length === 0) throw new Error('A lista de proxies está vazia. Adicione proxies na aba Proxies.')
  const usados = new Set(store.usadosNaRodada)
  const livre = lista.find((p) => !usados.has(p.id))
  if (!livre) throw new ProxiesEsgotados()
  marcarUsado(livre)
  return livre
}

export function repetirLista() {
  store.usadosNaRodada = []
  store.ponteiroSequencia = 0
}

export function zerarContagem() {
  store.setProxies(store.proxies.map((p) => ({ ...p, usos: 0 })))
}
