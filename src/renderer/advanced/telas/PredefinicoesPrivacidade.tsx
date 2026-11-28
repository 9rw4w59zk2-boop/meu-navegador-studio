import {parseProtectedPorts} from '../../../shared/port-protection'
import { useEffect, useState } from 'react'
import type { Configuracoes } from '../../../shared/advanced/types'
import {
  AJUSTES_REFORCADOS, AJUSTES_DESLIGADOS, validarAjustesPrivacidade,
  type AjustesPrivacidade, type PredefinicaoPrivacidade
} from '../../../shared/advanced/privacidade'
import { confirmar } from '../confirmar'

import { cpuLimits, memoryLimits, optionalFontFamilies, fallbackFamilies, validateIdentity } from '../../../shared/identity'

type Campo = 'clientRects'|'canvas'|'audio'|'webglImage'|'webglMetadata'|'fontes'|'graficos'|'dnt'|'cookiesTerceiros'|'redeLocal'|'rtc'|'localizacao'|'hardware'
const CAMPOS: { [K in Campo]: { titulo: string, dica: string, opcoes: { value: AjustesPrivacidade[K], label: string }[] } } = {
  clientRects: { titulo: 'Client Rects', dica: 'Redução de precisão via extensão local de início de documento; conserva elementos ocultos/vazios. Suporte depende do Chromium.', opcoes: [{value:'off',label:'Real / nativo'}, {value:'noise',label:'Precisão reduzida (⅛ px)'}] },
  canvas: { titulo: 'Canvas 2D', dica: 'Noise altera leituras/exportações; Block impede algumas leituras.', opcoes: [
    {value:'noise',label:'Noise'}, {value:'off',label:'Off (nativo)'}, {value:'block',label:'Block'}] },
  audio: { titulo: 'AudioContext', dica: 'Noise atua em áudio offline e leituras; Block restringe áudio offline.', opcoes: [
    {value:'noise',label:'Noise'}, {value:'off',label:'Off (nativo)'}, {value:'block',label:'Block'}] },
  webglImage: { titulo: 'WebGL Image', dica: 'Noise tem cobertura parcial; Off preserva leitura nativa.', opcoes: [
    {value:'noise',label:'Noise'}, {value:'off',label:'Off (nativo)'}] },
  webglMetadata: { titulo: 'WebGL Metadata', dica: 'Mask oculta ou altera rótulos de identificação; Off não usa a máscara.', opcoes: [
    {value:'mask',label:'Mask'}, {value:'off',label:'Off'}] },
  fontes: { titulo: 'Fontes reduzidas', dica: 'On limita famílias de fontes anunciadas.', opcoes: [
    {value:'on',label:'On'}, {value:'off',label:'Off'}] },
  graficos: { titulo: 'WebGPU', dica: 'Reduzido limita os identificadores gráficos. Bloquear impede obter um adaptador WebGPU.', opcoes: [
    {value:'off',label:'Real'}, {value:'on',label:'Reduzido'}, {value:'block',label:'Bloquear'}] },
  dnt: {titulo:'Do Not Track',dica:'Envia a preferência DNT nos pedidos HTTP.',opcoes:[{value:'off',label:'Padrão do perfil'},{value:'send',label:'Enviar DNT'}]},
  cookiesTerceiros: {titulo:'Cookies de terceiros',dica:'Controla cookies de terceiros não particionados.',opcoes:[{value:'off',label:'Padrão do perfil'},{value:'block',label:'Bloquear'}]},
  redeLocal: { titulo: 'Acesso de sites à rede local', dica: 'Aplica as permissões de rede local e loopback do Chromium.', opcoes: [
    {value:'off',label:'Padrão do Chromium'}, {value:'block',label:'Bloquear'}] },
  rtc: { titulo: 'WebRTC', dica: 'A restrição de UDP se aplica a conexões fora do proxy. Real exige uma rota direta.', opcoes: [
    {value:'altered',label:'Alterado (UDP restrito)'},{value:'route',label:'Seguir a rota'}, {value:'default',label:'Real'}, {value:'disable_non_proxied_udp',label:'Restringir UDP fora do proxy'},
    {value:'default_public_interface_only',label:'Interface pública padrão'},
    {value:'default_public_and_private_interfaces',label:'Interfaces pública e privada padrão'},
    {value:'blocked',label:'Desativado'}, {value:'proxyOnly',label:'Somente proxy'}] },
  localizacao: { titulo: 'Permissão de localização', dica: 'O site e o Windows também podem exigir consentimento.', opcoes: [
    {value:'native',label:'Usar permissões existentes'}, {value:'ask',label:'Perguntar'}, {value:'block',label:'Bloquear'}] },
  hardware: { titulo: 'Hardware reportado reduzido', dica: 'On informa limites menores de CPU e memória, sem alterar o hardware real.', opcoes: [
    {value:'on',label:'On'}, {value:'off',label:'Off'}] }
}

export const RESUMO_PRIVACIDADE = (ajustes: AjustesPrivacidade) =>
  ajustes.identidadeNormal ? 'Identidade copiada do Normal · '+ajustes.identidadeNormal.mode : `Client Rects: ${ajustes.clientRects} · Canvas: ${ajustes.canvas} · Áudio: ${ajustes.audio} · WebGL imagem: ${ajustes.webglImage} · Metadados: ${ajustes.webglMetadata} · Fontes: ${ajustes.fontes} · Gráficos: ${ajustes.graficos} · Hardware: ${ajustes.hardware} · Rede local: ${ajustes.redeLocal==='block'?'Bloquear':'Padrão'} · WebRTC: ${CAMPOS.rtc.opcoes.find(o=>o.value===(ajustes.rtc??'route'))?.label} · Localização: ${CAMPOS.localizacao.opcoes.find(o=>o.value===(ajustes.localizacao??'native'))?.label}`

export function PredefinicoesPrivacidade({ cfg, salvar }: {
  cfg: Pick<Configuracoes,'predefinicoesPrivacidade'|'predefinicaoPrivacidadePadrao'>
  salvar: (parcial: Partial<Configuracoes>) => Promise<boolean>
}) {
  const lista = cfg.predefinicoesPrivacidade ?? []
  const padrao = cfg.predefinicaoPrivacidadePadrao ?? 'anonimo'
  const [idEditando, setIdEditando] = useState<string | null>(null)
  const [nome, setNome] = useState('')
  const [ajustes, setAjustes] = useState<AjustesPrivacidade>({...AJUSTES_REFORCADOS})
  const [portas,setPortas]=useState('')
  const [aviso, setAviso] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [perfisNormais, setPerfisNormais] = useState<{id:string;name:string}[]>([])
  const [perfilNormalSelecionado, setPerfilNormalSelecionado] = useState('')
  const [carregandoNormal, setCarregandoNormal] = useState(false)
  useEffect(() => {
    if (idEditando === null) return
    let ativo=true
    void window.desktop.privacyPresetSources.list()
      .then(perfis => {if(ativo)setPerfisNormais(perfis)})
      .catch(()=>{if(ativo)setAviso('Não consegui listar os perfis Normais. Confira o catálogo Normal.')})
    return ()=>{ativo=false}
  },[idEditando])
  const copiarNormal = async () => {
    if (!perfilNormalSelecionado) {setAviso('Selecione o perfil configurado no Normal.');return}
    setCarregandoNormal(true)
    try {
      const source=window.desktop.privacyPresetSources
      const [identity,midiaNormal]=await Promise.all([source.getIdentity(perfilNormalSelecionado),source.getMedia(perfilNormalSelecionado)])
      const original=validateIdentity(identity)
      // Não copia credenciais, cookies ou dados de sites. Só a configuração de identidade.
      setAjustes(a=>({...a,rtcRelay:undefined,identidadeNormal:original,midiaNormal}))
      setAviso('Configuração completa do Normal copiada. Salve a predefinição para usá-la na Criação do Avançado.')
    } catch(e) {setAviso('Falha ao copiar configuração: '+(e instanceof Error?e.message:String(e)))}
    finally {setCarregandoNormal(false)}
  }
  const editar = (item?: PredefinicaoPrivacidade) => {
    setPortas(item?.ajustes.portasProtegidas?.join(', ')??'')
    setPerfilNormalSelecionado('')
    setIdEditando(item?.id ?? '')
    setNome(item?.nome ?? '')
    setAjustes(validarAjustesPrivacidade(item?.ajustes ?? AJUSTES_REFORCADOS))
    setAviso('')
  }
  const guardar = async () => {
    const titulo = nome.trim()
    if (!titulo || titulo.length > 80) {setAviso('Informe um nome de até 80 caracteres.');return}
    if (lista.some(item => item.id !== idEditando && item.nome.toLocaleLowerCase('pt-BR') === titulo.toLocaleLowerCase('pt-BR'))) {
      setAviso('Já existe uma predefinição com esse nome.'); return
    }
    if (!idEditando && lista.length >= 20) {setAviso('Limite de 20 predefinições.');return}
    setSalvando(true)
    try {
      const nova: PredefinicaoPrivacidade = {
        id: idEditando || crypto.randomUUID(), nome: titulo, ajustes: validarAjustesPrivacidade({...ajustes,portasProtegidas:ajustes.identidadeNormal?undefined:parseProtectedPorts(portas)})
      }
      const atualizada = idEditando ? lista.map(item => item.id === idEditando ? nova : item) : [...lista, nova]
      if (await salvar({predefinicoesPrivacidade: atualizada})) {
        setIdEditando(null)
        setAviso(`Predefinição "${titulo}" salva. Você já pode escolhê-la na Criação.`)
      } else setAviso('Não foi possível salvar. Confira os avisos do Studio.')
    } catch (e) {setAviso(String(e instanceof Error ? e.message : e))}
    finally {setSalvando(false)}
  }
  const remover = async (item: PredefinicaoPrivacidade) => {
    if (!await confirmar(`Excluir a predefinição "${item.nome}"? Perfis já criados não serão modificados.`)) return
    setSalvando(true)
    try {
      const novaLista = lista.filter(p => p.id !== item.id)
      const ok = await salvar({
        predefinicoesPrivacidade: novaLista,
        ...(padrao === item.id ? {predefinicaoPrivacidadePadrao:'anonimo'} : {})
      })
      if (ok) {setAviso('Predefinição excluída.');if (idEditando === item.id)setIdEditando(null)}
      else setAviso('Não foi possível excluir. Confira os avisos do Studio.')
    } finally {setSalvando(false)}
  }
  return <section className="painel">
    <h2>Minhas predefinições de privacidade</h2>
    <p className="dica">Crie uma configuração com seu nome e escolha cada controle. Depois, selecione-a como padrão para novos perfis ou escolha outra na aba Criação. Não altera perfis existentes.</p>
    <label className="campo">Usar por padrão nas próximas criações do Avançado
      <select aria-label="Predefinição padrão de privacidade" value={padrao} disabled={salvando||carregandoNormal}
        onChange={event=>void salvar({predefinicaoPrivacidadePadrao:event.target.value})}>
        <option value="anonimo">Privacidade reforçada (atual)</option>
        <option value="padrao">Padrão do Chromium</option>
        {lista.map(p=><option key={p.id} value={p.id}>{p.nome} (personalizada)</option>)}
      </select>
    </label>
    {lista.map(item=><div key={item.id} className="opcao" style={{display:'flex',flexDirection:'column',alignItems:'stretch',gap:8}}>
      <div className="linha" style={{flexWrap:'wrap'}}>
        <strong>{item.nome}</strong>{padrao===item.id && <span className="selo ok">Padrão</span>}
        <span className="espaco" />
        <button className="btn pequeno" disabled={salvando||carregandoNormal} onClick={()=>editar(item)}>Editar</button>
        <button className="btn pequeno" disabled={salvando||padrao===item.id} onClick={()=>void salvar({predefinicaoPrivacidadePadrao:item.id})}>Tornar padrão</button>
        <button className="btn pequeno perigo" disabled={salvando||carregandoNormal} onClick={()=>void remover(item)}>Excluir</button>
      </div>
      <span className="dica">{RESUMO_PRIVACIDADE(item.ajustes)}</span>
    </div>)}
    {idEditando===null ? <div className="linha"><button className="btn primario" disabled={salvando||lista.length>=20} onClick={()=>editar()}>+ Criar minha predefinição</button></div> : <div className="painel" style={{background:'var(--campo)',gap:12}}>
      <h3>{idEditando?'Editar minha predefinição':'Criar minha predefinição'}</h3>
      <label className="campo">Nome da configuração
        <input value={nome} maxLength={80} placeholder="Ex.: Meu padrão de perfis" onChange={event=>setNome(event.target.value)} />
      </label>
      <div className="painel" style={{gap:8}}>
        <h3>Copiar configuração completa do Normal</h3>
        <p className="dica">Crie um perfil no modo Normal e configure todos os controles que desejar. Selecione-o aqui para copiar a identidade e as políticas de câmera e microfone. Cookies, proxy e permissões concedidas a sites ficam no perfil de origem.</p>
        <div className="linha" style={{flexWrap:'wrap'}}>
          <select aria-label="Perfil Normal de origem" value={perfilNormalSelecionado} disabled={carregandoNormal||salvando} onChange={e=>setPerfilNormalSelecionado(e.target.value)}>
            <option value="">Escolher perfil Normal</option>
            {perfisNormais.map(perfil=><option key={perfil.id} value={perfil.id}>{perfil.name}</option>)}
          </select>
          <button className="btn pequeno" disabled={!perfilNormalSelecionado||carregandoNormal||salvando} onClick={()=>void copiarNormal()}>{carregandoNormal?'Lendo…':'Copiar todos os controles'}</button>
        </div>
        {ajustes.identidadeNormal && <div className="opcao">
          <strong>Configuração completa copiada</strong>
          <span className="dica">Modo: {ajustes.identidadeNormal.mode} · salva nesta predefinição; confira o resultado no Inspector após abrir o perfil.</span>
          <button className="btn pequeno" disabled={salvando||carregandoNormal} onClick={()=>setAjustes(a=>({...a,identidadeNormal:undefined,midiaNormal:undefined}))}>Remover cópia e editar controles desta tela</button>
        </div>}
      </div>
      <div style={{display:ajustes.identidadeNormal?'none':'contents'}}>
      <div className="linha" style={{flexWrap:'wrap'}}>
        <button className="btn pequeno" onClick={()=>setAjustes({...AJUSTES_DESLIGADOS,canvas:'noise',audio:'noise',webglImage:'noise'})}>Noise onde suportado</button>
        <button className="btn pequeno" onClick={()=>setAjustes({...AJUSTES_REFORCADOS,webglMetadata:'mask',hardware:'on'})}>Tudo On (proteções disponíveis)</button>
        <button className="btn pequeno" onClick={()=>{setPortas('');setAjustes({...AJUSTES_DESLIGADOS})}}>Tudo Off</button>
      </div>
      <div className="grade-campos" style={{gridTemplateColumns:'repeat(auto-fit, minmax(190px, 1fr))'}}>
        {(Object.keys(CAMPOS) as Campo[]).map(chave=><label className="campo" key={chave}>
          {CAMPOS[chave].titulo}
          <select value={ajustes[chave]} onChange={event=>setAjustes(valor=>({...valor,[chave]:event.target.value,...(chave==='fontes' && event.target.value==='off'?{fontesExtras:undefined}:{})}))}>
            {CAMPOS[chave].opcoes.map(item=><option value={item.value} key={item.value}>{item.label}</option>)}
          </select>
          <span className="dica">{CAMPOS[chave].dica}</span>
        </label>)}
      </div>
        <label className="campo">MAC de referência (metadado local)<input value={ajustes.enderecoMac??''} placeholder="02:00:00:00:00:01" onChange={e=>setAjustes(a=>({...a,enderecoMac:e.target.value||undefined}))}/></label>
        <label className="campo">Prefixo de mídia (após permissão)<input value={ajustes.nomeDispositivo??''} maxLength={15} placeholder="STUDIO-PC" onChange={e=>setAjustes(a=>({...a,nomeDispositivo:e.target.value||undefined}))}/></label>
        <small className="dica">MAC continua referência local; o nome altera rótulos de mídia visíveis após permissão. Não altera hardware ou Windows.</small>
        <h3>WebRTC Manual com servidor TURN</h3>
        <p className="dica">Escolha uma política que restrinja UDP fora do proxy. A página deve fornecer o servidor selecionado e a autenticação. Prefira turns: para usar TLS.</p>
        <label className="campo">Servidor TURN TCP/TLS<input placeholder="turns:relay.exemplo.com:5349?transport=tcp" value={ajustes.rtcRelay?.endpoint??''} onChange={e=>setAjustes(a=>({...a,rtcRelay:e.target.value?{endpoint:e.target.value}:undefined}))}/></label>
        <label className="campo">Portas TCP bloqueadas<input value={portas} placeholder="Ex.: 3389, 5900" onChange={e=>setPortas(e.target.value)}/></label>
        <h3>Hardware e janela</h3>
        <div className="grade-campos" style={{gridTemplateColumns:'repeat(auto-fit, minmax(190px, 1fr))'}}>
          <label className="campo">CPU divulgada
            <select value={ajustes.cpu??''} onChange={e=>setAjustes(a=>({...a,cpu:e.target.value?Number(e.target.value):undefined}))}>
              <option value="">Nativa / proteção geral</option>{cpuLimits.map(n=><option key={n} value={n}>{n} processadores lógicos (limite)</option>)}
            </select>
          </label>
          <label className="campo">RAM divulgada
            <select value={ajustes.memoria??''} onChange={e=>setAjustes(a=>({...a,memoria:e.target.value?Number(e.target.value):undefined}))}>
              <option value="">Nativa / proteção geral</option>{memoryLimits.map(n=><option key={n} value={n}>{n} GiB (limite)</option>)}
            </select>
          </label>
          <label className="campo">Tamanho inicial da janela (DIP)
            <input placeholder="Automático · ex.: 1280x720" value={ajustes.janela??''}
              onChange={e=>setAjustes(a=>({...a,janela:e.target.value||undefined}))}/>
            <span className="dica">Ajusta a janela, não o monitor físico.</span>
          </label>
        </div>
        <h3>Idioma, fuso e fontes</h3>
        <p className="dica">Client Rects Noise altera somente as leituras JS suportadas, mantendo a geometria de layout e a seleção nativa.</p>
        <div className="grade-campos" style={{gridTemplateColumns:'repeat(auto-fit, minmax(190px, 1fr))'}}>
          <label className="campo">Idiomas de conteúdo
            <input placeholder="Automático · ex.: pt-BR, en-US" value={(ajustes.idiomas??[]).join(', ')}
              onChange={e=>setAjustes(a=>({...a,idiomas:e.target.value ? e.target.value.split(',').map(v=>v.trim()) : undefined}))}/>
          </label>
          <label className="campo">Fuso IANA
            <input placeholder="Automático · ex.: America/Sao_Paulo" value={ajustes.fuso??''}
              onChange={e=>setAjustes(a=>({...a,fuso:e.target.value||undefined}))}/>
          </label>
          <label className="campo">Família sans-serif
            <select value={ajustes.fonteSans??''} onChange={e=>setAjustes(a=>({...a,fonteSans:e.target.value as AjustesPrivacidade['fonteSans']||undefined}))}>
              <option value="">Automática</option>{fallbackFamilies.map(f=><option key={f}>{f}</option>)}
            </select>
          </label>
        </div>
        {ajustes.fontes==='on' && <fieldset><legend>Famílias adicionais na lista reduzida</legend>
          {optionalFontFamilies.map(f=><label key={f} style={{marginRight:12}}><input type="checkbox"
            checked={!!ajustes.fontesExtras?.includes(f)} onChange={e=>setAjustes(a=>({...a,fontesExtras:e.target.checked?[...(a.fontesExtras??[]),f]:(a.fontesExtras??[]).filter(n=>n!==f)}))}/>{f}</label>)}
        </fieldset>}
        <h3>Dispositivos de teste</h3>
        <div className="grade-campos" style={{gridTemplateColumns:'repeat(auto-fit, minmax(190px, 1fr))'}}>
          <label className="campo">Dispositivos de mídia
            <select value={ajustes.cameras!==undefined || ajustes.audioEntradas!==undefined || ajustes.audioSaidas!==undefined?'synthetic':'real'}
              onChange={e=>setAjustes(a=>e.target.value==='real'?{...a,cameras:undefined,audioEntradas:undefined,audioSaidas:undefined}:{...a,cameras:0})}>
              <option value="real">Dispositivos reais</option><option value="synthetic">Dispositivos de teste</option>
            </select>
          </label>
          {(ajustes.cameras!==undefined || ajustes.audioEntradas!==undefined || ajustes.audioSaidas!==undefined) && <>
            <label className="campo">Câmeras sintéticas<select value={ajustes.cameras??0} onChange={e=>setAjustes(a=>({...a,cameras:Number(e.target.value)}))}>
              {Array.from({length:11},(_,i)=><option key={i}>{i}</option>)}
            </select></label>
            <label className="campo">Entradas de áudio sintéticas<select value={ajustes.audioEntradas??3} onChange={e=>setAjustes(a=>({...a,audioEntradas:Number(e.target.value)}))}>
              {Array.from({length:11},(_,i)=><option key={i}>{i}</option>)}
            </select></label>
            <label className="campo">Saídas de áudio sintéticas<select value={ajustes.audioSaidas??3} onChange={e=>setAjustes(a=>({...a,audioSaidas:Number(e.target.value)}))}>
              {Array.from({length:11},(_,i)=><option key={i}>{i}</option>)}
            </select></label>
          </>}
        </div>
      </div>
      <div className="linha" style={{justifyContent:'flex-end'}}>
        <button className="btn" disabled={salvando||carregandoNormal} onClick={()=>setIdEditando(null)}>Cancelar</button>
        <button className="btn primario" disabled={salvando||carregandoNormal||!nome.trim()} onClick={()=>void guardar()}>{salvando?'Salvando…':'Salvar minha predefinição'}</button>
      </div>
    </div>}
    {aviso && <p role="status" className="dica">{aviso}</p>}
    <span className="dica">A predefinição registra as escolhas solicitadas. Consulte o Inspector do perfil aberto para conferir as medições disponíveis.</span>
  </section>
}
