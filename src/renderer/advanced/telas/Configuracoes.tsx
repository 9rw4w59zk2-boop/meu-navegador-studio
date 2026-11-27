import { lazy, Suspense, useEffect, useId, useState } from 'react'
import { chamar, formatarGB, useConfig, useEstado, useRede } from '../api'
import { PcSecundario } from './PcSecundario'
import { RecursosExtras } from './RecursosExtras'
import { Opcao } from '../componentes'
import { confirmar } from '../confirmar'
import { normalizeSite } from '../../../shared/advanced/site-url'
import { PredefinicoesPrivacidade } from './PredefinicoesPrivacidade'

type Aba = 'execucao' | 'identidade' | 'motor' | 'pc2' | 'comfy' | 'geral' | 'extras'

const ConfigComfy = ('completa' as string) === 'completa' ? lazy(() => import('./ia/ConfigComfy')) : null

export function Configuracoes({ abaInicial }: { abaInicial?: string }) {
  const [cfg, salvar] = useConfig()
  const estado = useEstado()
  const [aba, setAba] = useState<Aba>((abaInicial as Aba) ?? 'execucao')
  useEffect(() => {
    if (abaInicial) setAba(abaInicial as Aba)
  }, [abaInicial])
  const rede = useRede()
  const [teste, setTeste] = useState<{ catalogo?: boolean; motor?: boolean; nuvem?: boolean; local?: boolean; version?: string; erro?: string } | null>(null)
  const [testando, setTestando] = useState(false)
  const [etiquetaExclusao, setEtiquetaExclusao] = useState('')
  const [erroExclusao, setErroExclusao] = useState('')
  const erroExclusaoId = useId()
  useEffect(() => { setEtiquetaExclusao(cfg?.etiquetaApagarAoSair ?? '') }, [cfg?.etiquetaApagarAoSair])
  if (!cfg) return null

  const salvarEtiquetaExclusao = async () => {
    const etiqueta = etiquetaExclusao.trim()
    if (cfg.apagarAoSair && !etiqueta) {
      setErroExclusao('Informe a etiqueta exata. Para remover a etiqueta, desative primeiro a exclusão automática.')
      return
    }
    setErroExclusao('')
    if (etiqueta !== cfg.etiquetaApagarAoSair) await salvar({ etiquetaApagarAoSair: etiqueta })
  }

  const abas: [Aba, string][] = [['execucao', 'Execução'], ['identidade', 'Privacidade / Fingerprint'], ['motor', 'Motor do navegador'], ['pc2', 'PC secundário'], ['comfy', 'ComfyUI'], ['geral', 'Geral'], ['extras', 'Novos recursos']].filter(
    ([v]) => (v !== 'pc2' && v !== 'comfy') || (rede?.edicao === 'completa' && (v !== 'comfy' || !!ConfigComfy))
  ) as [Aba, string][]

  return (
    <>
      <div className="cabecalho">
        <div>
          <h1>Configurações</h1>
          <p className="sub">As alterações são salvas automaticamente.</p>
        </div>
      </div>
      <div className="linha">
        {abas.map(([v, t]) => (
          <button key={v} className={`pilula ${aba === v ? 'ativa' : ''}`} onClick={() => setAba(v)}>{t}</button>
        ))}
      </div>

      {aba === 'identidade' && <PredefinicoesPrivacidade cfg={cfg} salvar={salvar} />}

      {aba === 'execucao' && (
        <>
          <section className="painel">
            <label className="campo">
              Site ao abrir os navegadores
              <EnderecoInicial value={cfg.siteInicial} save={value => salvar({siteInicial:value})}/>
            </label>
            <span className="dica">Perfis com site próprio continuam abrindo no deles.</span>
          </section>
          <section className="painel" style={{ gap: 0, paddingTop: 6, paddingBottom: 6 }}>
            <Opcao titulo="Conferir o IP de cada perfil" desc="Ao abrir, verifica o IP de saída e o país e mostra na aba Ao vivo." ligada={cfg.conferirIp} aoMudar={(v) => salvar({ conferirIp: v })} />
            <Opcao titulo="Testar proxy antes de abrir" desc="Desligado: os perfis abrem direto, sem esperar teste." ligada={cfg.testarProxyAntes} aoMudar={(v) => salvar({ testarProxyAntes: v })} />
            <Opcao
              titulo="Manter todas as janelas ativas, mesmo cobertas"
              desc="Reduz a limitação de processamento em janelas cobertas ou minimizadas. Pode aumentar o uso de CPU e GPU. A mudança é aplicada ao abrir ou reabrir cada perfil do modo Avançado."
              ligada={cfg.manterAtivas !== false}
              aoMudar={(v) => salvar({ manterAtivas: v })}
            />
            <div className="opcao" style={{ flexWrap: 'wrap', gap: 12 }}>
              <label className="campo">
                Navegadores abrindo ao mesmo tempo
                <select className="solto" value={cfg.aberturasSimultaneas ?? 2} onChange={(e) => salvar({ aberturasSimultaneas: Number(e.target.value) })}>
                  {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
                <span className="dica">Limita apenas as aberturas simultâneas. Os perfis que já abriram continuam funcionando enquanto os próximos iniciam.</span>
              </label>
              <label className="campo">
                Intervalo entre aberturas
                <select className="solto" value={cfg.intervaloEntreAberturasMs ?? 1500} onChange={(e) => salvar({ intervaloEntreAberturasMs: Number(e.target.value) })}>
                  <option value={0}>Sem intervalo</option>
                  <option value={1000}>1 segundo</option>
                  <option value={1500}>1,5 segundo</option>
                  <option value={3000}>3 segundos</option>
                  <option value={5000}>5 segundos</option>
                </select>
              </label>
            </div>
            <Opcao titulo="Reorganizar janelas após cada grupo de cinco aberturas" desc="Reposiciona as janelas ao concluir um grupo. Em grades lotadas, janelas extras podem continuar parcialmente sobrepostas." ligada={cfg.reorganizarAposLote !== false} aoMudar={(v) => salvar({ reorganizarAposLote: v })} />
            <Opcao titulo="Diagnóstico de reprodução de vídeos" desc="Verifica passivamente se o tempo do player avança. Mostra estado inconclusivo quando não há evidência suficiente. Não inicia reprodução." ligada={cfg.diagnosticoReproducao !== false} aoMudar={(v) => salvar({ diagnosticoReproducao: v })} />
            <Opcao titulo="Recuperação limitada de carregamento travado" desc="Depois de confirmar buffering por pelo menos 45 s, tenta atualizar a página até duas vezes, com intervalo mínimo de 60 s. Não interfere quando há anúncio ou vídeo pausado. Depois solicita intervenção." ligada={cfg.recuperarTravamento !== false} aoMudar={(v) => salvar({ recuperarTravamento: v })} />
            <div className="opcao">
              <label className="campo">
                Preferência de cookies para perfis existentes
                <select className="solto" value={cfg.cookiesPadrao ?? 'recusar'} onChange={(e) => salvar({ cookiesPadrao: e.target.value as 'aceitar' | 'recusar' | 'desligado' })}>
                  <option value="recusar">Recusar quando disponível</option>
                  <option value="aceitar">Aceitar quando disponível</option>
                  <option value="desligado">Não interferir</option>
                </select>
              </label>
            </div>
            <Opcao titulo="Organizar janelas ao abrir" desc="Usa a grade definida na aba Janelas." ligada={cfg.janelas.ativo} aoMudar={(v) => salvar({ janelas: { ...cfg.janelas, ativo: v } })} />
            <Opcao titulo="Reabrir após interrupção da sessão" desc={`Faz até ${cfg.tentativasReabrir} tentativas adicionais de abrir o perfil. Os perfis que você encerrar não são reabertos automaticamente.`} ligada={cfg.reabrirSeCair} aoMudar={(v) => salvar({ reabrirSeCair: v })} />
            {cfg.reabrirSeCair && (
              <div className="opcao">
                <div className="opcao-titulo">Tentativas de reabrir</div>
                <input className="solto" type="number" min={1} max={20} step={1} value={cfg.tentativasReabrir} onChange={(e) => salvar({ tentativasReabrir: Math.min(20,Math.max(1, Math.trunc(Number(e.target.value)||1))) })} style={{ width: 90 }} aria-label="Tentativas de reabrir" />
              </div>
            )}
          </section>
          <section className="painel">
            <Opcao titulo="Limitador de memória RAM" desc="Para de abrir navegadores quando o PC chegar ao limite." ligada={cfg.limitadorRam} aoMudar={(v) => salvar({ limitadorRam: v })} />
            <Opcao titulo="Limpar a RAM sozinho ao chegar no limite" desc="Antes de esperar, solicita a liberação de memória dos processos gerenciados do modo Avançado. Nenhum outro aplicativo é alterado." ligada={cfg.limparRamAuto} aoMudar={(v) => salvar({ limparRamAuto: v })} />
            <label className="campo">
              <span className="linha" style={{ justifyContent: 'space-between' }}>
                <span>Limite</span>
                <strong style={{ fontFamily: 'var(--titulo)', fontSize: 20, color: 'var(--texto)' }}>{cfg.limiteRam}%</strong>
              </span>
              <input type="range" min={50} max={98} value={cfg.limiteRam} onChange={(e) => salvar({ limiteRam: Number(e.target.value) })} style={{ height: 'auto', padding: 0, border: 0, background: 'transparent', accentColor: 'var(--roxo)' }} />
            </label>
            {estado && (
              <span className="dica">
                Uso agora: {estado.ram.porcentagem}% ({formatarGB(estado.ram.usada)} de {formatarGB(estado.ram.total)})
              </span>
            )}
          </section>
        </>
      )}

      {aba === 'motor' && (
        <section className="painel">
          <h2>Motor integrado ao Studio</h2>
          <p className="sub">Os perfis deste modo usam o catálogo Avançado e os motores Chromium instalados.</p>
          <button className="btn primario" disabled={testando} onClick={async () => {
            setTestando(true)
            try { setTeste(await chamar('testarMotor')) }
            catch (e) { setTeste({erro: String(e instanceof Error ? e.message : e)}) }
            finally { setTestando(false) }
          }}>{testando ? 'Conferindo…' : 'Conferir motor'}</button>
          {teste && <div className="linha">
            <span className={`selo ${(teste.catalogo ?? teste.nuvem) ? 'ok' : 'erro'}`}>Catálogo: {(teste.catalogo ?? teste.nuvem) ? 'pronto' : 'indisponível'}</span>
            <span className={`selo ${(teste.motor ?? teste.local) ? 'ok' : 'erro'}`}>Chromium: {(teste.motor ?? teste.local) ? teste.version ?? 'instalado' : 'indisponível'}</span>
          </div>}
          {teste?.erro && <div className="aviso" role="alert">{teste.erro}</div>}
        </section>
      )}

      {aba === 'pc2' && <PcSecundario status={rede} />}
      {aba === 'comfy' && ConfigComfy && (
        <Suspense fallback={<div className="vazio">Carregando…</div>}>
          <ConfigComfy />
        </Suspense>
      )}

      {aba === 'extras' && <RecursosExtras />}

      {aba === 'geral' && (
        <section className="painel" style={{ gap: 0, paddingTop: 6, paddingBottom: 6 }}>
          <Opcao titulo="Iniciar com o Windows" desc="O app abre sozinho quando você liga o PC." ligada={cfg.iniciarComWindows} aoMudar={(v) => salvar({ iniciarComWindows: v })} />
          <Opcao titulo="Encerrar o Studio ao fechar a central" desc="Ligado: o botão X encerra o Studio e seus perfis. Desligado: a central fica na bandeja, com os modos Normal e Avançado funcionando. Sair do Studio pela bandeja e instalar atualizações encerram as sessões." ligada={cfg.fecharTodosAoSair} aoMudar={(v) => salvar({ fecharTodosAoSair: v })} />
          <Opcao
            titulo="Apagar perfis com etiqueta ao sair"
            desc="Apaga apenas os perfis do modo Avançado com a etiqueta escolhida ao fechar o Studio. A exclusão é permanente."
            ligada={cfg.apagarAoSair}
            aoMudar={async (v) => {
              if (!v) { setErroExclusao(''); await salvar({ apagarAoSair: false }); return }
              const etiqueta = etiquetaExclusao.trim()
              if (!etiqueta) { setErroExclusao('Informe a etiqueta exata antes de ativar a exclusão automática.'); return }
              if (await confirmar(`Apagar automaticamente, ao sair, apenas os perfis do modo Avançado com a etiqueta exata "${etiqueta}"? A exclusão é permanente.`, {perigo:true})) {
                setErroExclusao('')
                await salvar({ apagarAoSair: true, etiquetaApagarAoSair: etiqueta })
              }
            }}
          />
          <div className="opcao" style={{ alignItems: 'flex-start', flexDirection: 'column', gap: 8 }}>
            <label className="campo" style={{ width: '100%' }}>
              Etiqueta exata dos perfis a apagar
              <input value={etiquetaExclusao} onChange={(e) => { setEtiquetaExclusao(e.target.value); setErroExclusao('') }} onBlur={salvarEtiquetaExclusao} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void salvarEtiquetaExclusao() } }} placeholder="Informe uma etiqueta" aria-invalid={!!erroExclusao} aria-describedby={erroExclusao ? erroExclusaoId : undefined} />
            </label>
            {erroExclusao && <span id={erroExclusaoId} role="alert" className="dica">{erroExclusao}</span>}
            <span className="dica">
              {cfg.apagarAoSair && cfg.etiquetaApagarAoSair.trim()
                ? `Ao sair, serão apagados apenas os perfis avançados com a etiqueta exata "${cfg.etiquetaApagarAoSair.trim()}". Os demais perfis serão preservados.`
                : 'Escolha a etiqueta antes de ativar. A exclusão automática está desativada.'}
            </span>
          </div>
        </section>
      )}
    </>
  )
}

function EnderecoInicial({value,save}:{value:string;save:(value:string)=>Promise<boolean>}) {
  const errorId=useId()
  const [draft,setDraft]=useState(value)
  const [error,setError]=useState('')
  useEffect(()=>setDraft(value),[value])
  const persist=async()=>{
    let requested:string
    try {requested=normalizeSite(draft)}
    catch(cause){setError(cause instanceof Error?cause.message:String(cause));return}
    setDraft(requested)
    if(requested===value){setError('');return}
    setError('')
    if(!await save(requested))setError('Não foi possível salvar o endereço. A configuração anterior foi mantida.')
  }
  return <><input type="url" value={draft} onChange={e=>setDraft(e.target.value)} onBlur={persist} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();void persist()}}} aria-label="Site ao abrir os navegadores" aria-invalid={!!error} aria-describedby={error?errorId:undefined}/>{error&&<span id={errorId} role="alert" className="dica">{error}</span>}</>
}
