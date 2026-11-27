import { Component, Suspense, lazy, useEffect, useState, type ReactNode } from 'react'
import type { ItemGaleria, PedidoPrompt, StatusIA } from '../../shared/advanced/types'
import { chamar, errorText, ouvir, reportError, useAdvancedContext, useEstado, useRede } from './api'
import { advancedNavigation, type AdvancedSection } from './navigation'
import { Perfis } from './telas/Perfis'
import { AoVivo } from './telas/AoVivo'
import { Janelas } from './telas/Janelas'
import { Proxies } from './telas/Proxies'
import { PcSecundario } from './telas/PcSecundario'
import { PainelHardware } from './telas/Hardware'
import { Lives } from './telas/Lives'
import { LivesVps } from './telas/LivesVps'
import { Configuracoes } from './telas/Configuracoes'
import { Atualizacoes } from './telas/Atualizacoes'
import { Sugestoes } from './telas/Sugestoes'
import { Logs } from './telas/Logs'
import { Galeria, useGaleria } from './telas/ia/comum'
import { GeradorPrompt } from './telas/ia/GeradorPrompt'
import { PerguntaProxies } from './PerguntaProxies'
import { JanelaConfirmacao } from './confirmar'
import './advanced.css'
export { advancedNavigation, type AdvancedSection }
const CriarImagens = lazy(() => import('./telas/ia/CriarImagens'))
const Animar = lazy(() => import('./telas/ia/Animar'))

class SectionBoundary extends Component<{children: ReactNode}, {error: string}> {
  state = {error: ''}
  static getDerivedStateFromError(error: unknown) { return {error: errorText(error)} }
  render() {
    if (this.state.error) return <section className="painel" role="alert"><h2>Não foi possível exibir esta seção</h2><p>{this.state.error}</p><button className="btn" onClick={() => this.setState({error:''})}>Tentar novamente</button></section>
    return this.props.children
  }
}

/** Switching workspace visibility never stops the backend or the advanced routine. */
export function AdvancedWorkspace({section = 'perfis', onNavigate}: {section?: AdvancedSection; onNavigate?: (section: AdvancedSection) => void}) {
  const [localSection, setLocalSection] = useState<AdvancedSection>(section)
  const page = onNavigate ? section : localSection
  const navigate = (target: AdvancedSection) => { setLocalSection(target); onNavigate?.(target) }
  const [forAnimation, setForAnimation] = useState<ItemGaleria | null>(null)
  const [configurationTab, setConfigurationTab] = useState<string>()
  const [error, setError] = useState('')
  const [liveWarning, setLiveWarning] = useState<{titulo: string; texto: string} | null>(null)
  const [working, setWorking] = useState(false)
  const network = useRede()
  const state = useEstado()
  const activeCount = state?.navegadores.filter(item => item.status !== 'fechado').length ?? 0
  const context = useAdvancedContext()
  const targetOffline = network?.papel === 'principal' && !network.conectado
  useEffect(() => {
    const handler = (event: Event) => setError((event as CustomEvent<string>).detail)
    const rejection = (event: PromiseRejectionEvent) => {
      if (event.reason?.advancedAction) { event.preventDefault(); setError(errorText(event.reason)) }
    }
    window.addEventListener('studio:advanced-error', handler)
    window.addEventListener('unhandledrejection', rejection)
    const stop = ouvir('obs-alerta', setLiveWarning)
    return () => { window.removeEventListener('studio:advanced-error', handler); window.removeEventListener('unhandledrejection', rejection); stop() }
  }, [])
  const configureComfy = () => { setConfigurationTab('comfy'); navigate('config') }
  const animate = (item: ItemGaleria) => { setForAnimation(item); navigate('animar') }
  const pause = async () => {
    if (!state) return
    setWorking(true)
    try { await chamar(state.pausado ? 'retomar' : 'pausar') }
    catch (error) { reportError(error) }
    finally { setWorking(false) }
  }
  return <div className="advanced-workspace" data-workspace="advanced">
    <div className="advanced-runtime" aria-label="Estado da rotina avançada">
      <span className="advanced-runtime-target"><span className={`pontinho ${state?.pausado ? 'paused' : targetOffline ? 'offline' : ''}`} />{network?.papel === 'principal' ? network.nomeOutroPc || 'Selecione um computador' : network?.papel === 'secundario' ? `${network.meuNome} · secundário` : 'Este computador'}</span>
      <span><strong>{activeCount}</strong> {activeCount===1?'perfil ativo':'perfis ativos'}</span>
      <span><strong>{state?.fila ?? 0}</strong> na fila</span>
      <span className="espaco" />
      <button className="btn pequeno" disabled={!state || working || targetOffline} onClick={pause}>{working ? 'Aguarde…' : state?.pausado ? 'Retomar rotina' : 'Pausar rotina'}</button>
    </div>
    {error && <div className="aviso advanced-error" role="alert"><span>{error}</span><button className="btn pequeno" onClick={() => setError('')}>Fechar aviso</button></div>}
    {liveWarning && <div className="aviso advanced-error" role="alert"><span><strong>{liveWarning.titulo}</strong> {liveWarning.texto}</span><button className="btn pequeno" onClick={() => {setLiveWarning(null);navigate('lives')}}>Ver lives</button><button className="btn pequeno" onClick={() => setLiveWarning(null)}>Dispensar</button></div>}
    {targetOffline && page !== 'computadores' && <div className="aviso linha"><span>{network.conectando ? `Conectando a ${network.endereco}…` : network.erro || 'O computador selecionado está desconectado.'}</span><span className="espaco"/><button className="btn pequeno" onClick={() => navigate('computadores')}>Ver computadores</button></div>}
    {state?.pausado && <div className="faixa-pausa">Rotina pausada: novas aberturas e reaberturas aguardam o comando Retomar. Os perfis abertos permanecem disponíveis.</div>}
    {!!state?.avisos.length && <div className="aviso linha"><span>{state.avisos[state.avisos.length - 1]}</span><span className="espaco"/><button className="btn pequeno" onClick={() => chamar('limparAvisos')}>Entendi</button></div>}
    <SectionBoundary key={`${context}:${page}`}>
      <div className="advanced-page">
        {(page === 'perfis' || page === 'favoritos') && <Perfis estado={state} abaFavoritos={page === 'favoritos'} aoNavegarAoVivo={() => navigate('vivo')}/>}
        {page === 'vivo' && <AoVivo estado={state}/>}
        {page === 'janelas' && <Janelas/>}
        {page === 'proxies' && <Proxies esgotados={!!state?.proxiesEsgotados}/>}
        {page === 'computadores' && <><header className="cabecalho"><div><h1>Computadores</h1><p className="sub">Pareie os seus computadores e escolha onde executar cada rotina.</p></div></header><PcSecundario status={network}/></>}
        {page === 'hardware' && <><header className="cabecalho"><div><h1>Hardware</h1><p className="sub">Recursos deste computador e dos computadores pareados.</p></div></header><PainelHardware/><ResourcesControl/></>}
        {page === 'config' && <Configuracoes abaInicial={configurationTab}/>}
        {page === 'atualizacoes' && <Atualizacoes/>}
        {page === 'sugestoes' && <Sugestoes/>}
        {page === 'logs' && <Logs/>}
        {page === 'lives' && <Lives/>}
        {page === 'lives-vps' && <><header className="cabecalho"><div><h1>Lives VPS</h1><p className="sub">Acompanhe os seus painéis de transmissão.</p></div></header><LivesVps/></>}
        {(page === 'imagens' || page === 'animar') && <Suspense fallback={<div className="vazio" role="status">Abrindo a central de criação…</div>}>{page === 'imagens' ? <CriarImagens aoAnimar={animate} aoConfigurar={configureComfy}/> : <Animar inicial={forAnimation} aoConfigurar={configureComfy}/>}</Suspense>}
        {page === 'galeria' && <GalleryPage onAnimate={animate}/>}
        {page === 'prompts' && <PromptPage onConfigure={configureComfy}/>}
      </div>
    </SectionBoundary>
    <PerguntaProxies/>
    <JanelaConfirmacao/>
  </div>
}
export default AdvancedWorkspace

function GalleryPage({onAnimate}: {onAnimate: (item: ItemGaleria) => void}) {
  const [images] = useGaleria('imagem')
  const [videos] = useGaleria('video')
  const [type, setType] = useState<'imagem' | 'video'>('imagem')
  return <><header className="cabecalho"><div><h1>Galeria</h1><p className="sub">Imagens e vídeos criados no modo Avançado.</p></div></header><div className="linha"><button className={`pilula ${type === 'imagem' ? 'ativa':''}`} onClick={() => setType('imagem')}>Imagens · {images.length}</button><button className={`pilula ${type === 'video' ? 'ativa':''}`} onClick={() => setType('video')}>Vídeos · {videos.length}</button></div><Galeria lista={type === 'imagem' ? images : videos} aoAnimar={onAnimate}/></>
}
function PromptPage({onConfigure}: {onConfigure: () => void}) {
  const [type, setType] = useState<PedidoPrompt['tipo']>('imagem')
  const [text, setText] = useState('')
  const [copied, setCopied] = useState(false)
  return <><header className="cabecalho"><div><h1>Prompts</h1><p className="sub">Crie e refine os textos para imagens, edição e animação.</p></div><button className="btn" onClick={onConfigure}>Configurar geração</button></header><section className="painel"><label className="campo">Tipo de criação<select value={type} onChange={e => setType(e.target.value as PedidoPrompt['tipo'])}><option value="imagem">Imagem</option><option value="editar">Editar uma imagem</option><option value="video">Vídeo</option></select></label><GeradorPrompt key={type} tipo={type} atual={text} aoUsar={result => {setText(result.prompt);setCopied(false)}}/><label className="campo">Seu prompt<textarea rows={8} value={text} onChange={e => {setText(e.target.value);setCopied(false)}}/></label><div className="linha"><button className="btn primario" disabled={!text.trim()} onClick={async () => {await navigator.clipboard.writeText(text);setCopied(true)}}>{copied ? 'Copiado' : 'Copiar prompt'}</button></div></section></>
}
function ResourcesControl() {
  const [status, setStatus] = useState<StatusIA | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  useEffect(() => {
    void chamar<StatusIA>('iaStatus').then(setStatus).catch(reportError)
    return ouvir('ia-status', setStatus)
  }, [])
  const run = async (action: string) => {setBusy(true);setMessage('');try {await chamar(action);setStatus(await chamar<StatusIA>('iaStatus'))}catch(error){reportError(error)}finally{setBusy(false)}}
  return <section className="painel"><h2>Uso de recursos</h2><p className="sub">Controle a criação por IA e a memória dos navegadores gerenciados.</p><div className="linha"><button className="btn" disabled={busy || !status} onClick={() => run(status?.desligada ? 'iaLigar':'iaDesligar')}>{status?.desligada ? 'Ligar a IA':'Desligar a IA'}</button><button className="btn" disabled={busy} onClick={async () => {setBusy(true);try {const result = await chamar<{antes:number;depois:number;liberado:number}>('limparRam');setMessage(`RAM: ${result.antes}% → ${result.depois}%. ${Math.max(0,result.liberado/1024**2).toFixed(0)} MB liberados.`)}catch(error){reportError(error)}finally{setBusy(false)}}}>Liberar memória dos perfis</button></div>{status && <label className="linha"><input type="checkbox" checked={status.autoDesligar !== false} onChange={e => {const enabled = e.target.checked; void chamar('iaAutoDesligar',enabled).then(() => setStatus({...status,autoDesligar:enabled})).catch(reportError)}}/>Pausar IA automaticamente durante a execução dos navegadores</label>}{message && <p className="dica" role="status">{message}</p>}</section>
}
