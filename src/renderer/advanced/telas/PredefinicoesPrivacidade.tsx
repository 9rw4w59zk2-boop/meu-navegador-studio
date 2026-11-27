import { useState } from 'react'
import type { Configuracoes } from '../../../shared/advanced/types'
import {
  AJUSTES_REFORCADOS, AJUSTES_DESLIGADOS, validarAjustesPrivacidade,
  type AjustesPrivacidade, type PredefinicaoPrivacidade
} from '../../../shared/advanced/privacidade'
import { confirmar } from '../confirmar'

const CAMPOS: { [K in keyof AjustesPrivacidade]: { titulo: string, dica: string, opcoes: { value: AjustesPrivacidade[K], label: string }[] } } = {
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
    {value:'route',label:'Seguir a rota'}, {value:'default',label:'Real'}, {value:'disable_non_proxied_udp',label:'Restringir UDP fora do proxy'},
    {value:'default_public_interface_only',label:'Interface pública padrão'},
    {value:'default_public_and_private_interfaces',label:'Interfaces pública e privada padrão'},
    {value:'blocked',label:'Desativado'}, {value:'proxyOnly',label:'Somente proxy'}] },
  localizacao: { titulo: 'Permissão de localização', dica: 'O site e o Windows também podem exigir consentimento.', opcoes: [
    {value:'native',label:'Usar permissões existentes'}, {value:'ask',label:'Perguntar'}, {value:'block',label:'Bloquear'}] },
  hardware: { titulo: 'Hardware reportado reduzido', dica: 'On informa limites menores de CPU e memória, sem alterar o hardware real.', opcoes: [
    {value:'on',label:'On'}, {value:'off',label:'Off'}] }
}

export const RESUMO_PRIVACIDADE = (ajustes: AjustesPrivacidade) =>
  `Canvas: ${ajustes.canvas} · Áudio: ${ajustes.audio} · WebGL imagem: ${ajustes.webglImage} · Metadados: ${ajustes.webglMetadata} · Fontes: ${ajustes.fontes} · Gráficos: ${ajustes.graficos} · Hardware: ${ajustes.hardware} · Rede local: ${ajustes.redeLocal==='block'?'Bloquear':'Padrão'} · WebRTC: ${CAMPOS.rtc.opcoes.find(o=>o.value===(ajustes.rtc??'route'))?.label} · Localização: ${CAMPOS.localizacao.opcoes.find(o=>o.value===(ajustes.localizacao??'native'))?.label}`

export function PredefinicoesPrivacidade({ cfg, salvar }: {
  cfg: Pick<Configuracoes,'predefinicoesPrivacidade'|'predefinicaoPrivacidadePadrao'>
  salvar: (parcial: Partial<Configuracoes>) => Promise<boolean>
}) {
  const lista = cfg.predefinicoesPrivacidade ?? []
  const padrao = cfg.predefinicaoPrivacidadePadrao ?? 'anonimo'
  const [idEditando, setIdEditando] = useState<string | null>(null)
  const [nome, setNome] = useState('')
  const [ajustes, setAjustes] = useState<AjustesPrivacidade>({...AJUSTES_REFORCADOS})
  const [aviso, setAviso] = useState('')
  const [salvando, setSalvando] = useState(false)
  const editar = (item?: PredefinicaoPrivacidade) => {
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
        id: idEditando || crypto.randomUUID(), nome: titulo, ajustes: validarAjustesPrivacidade(ajustes)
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
      <select aria-label="Predefinição padrão de privacidade" value={padrao} disabled={salvando}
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
        <button className="btn pequeno" disabled={salvando} onClick={()=>editar(item)}>Editar</button>
        <button className="btn pequeno" disabled={salvando||padrao===item.id} onClick={()=>void salvar({predefinicaoPrivacidadePadrao:item.id})}>Tornar padrão</button>
        <button className="btn pequeno perigo" disabled={salvando} onClick={()=>void remover(item)}>Excluir</button>
      </div>
      <span className="dica">{RESUMO_PRIVACIDADE(item.ajustes)}</span>
    </div>)}
    {idEditando===null ? <div className="linha"><button className="btn primario" disabled={salvando||lista.length>=20} onClick={()=>editar()}>+ Criar minha predefinição</button></div> : <div className="painel" style={{background:'var(--campo)',gap:12}}>
      <h3>{idEditando?'Editar minha predefinição':'Criar minha predefinição'}</h3>
      <label className="campo">Nome da configuração
        <input value={nome} maxLength={80} placeholder="Ex.: Meu padrão de perfis" onChange={event=>setNome(event.target.value)} />
      </label>
      <div className="linha" style={{flexWrap:'wrap'}}>
        <button className="btn pequeno" onClick={()=>setAjustes({...AJUSTES_DESLIGADOS,canvas:'noise',audio:'noise',webglImage:'noise'})}>Noise onde suportado</button>
        <button className="btn pequeno" onClick={()=>setAjustes({...AJUSTES_REFORCADOS,webglMetadata:'mask',hardware:'on'})}>Tudo On (proteções disponíveis)</button>
        <button className="btn pequeno" onClick={()=>setAjustes({...AJUSTES_DESLIGADOS})}>Tudo Off</button>
      </div>
      <div className="grade-campos" style={{gridTemplateColumns:'repeat(auto-fit, minmax(190px, 1fr))'}}>
        {(Object.keys(CAMPOS) as (keyof AjustesPrivacidade)[]).map(chave=><label className="campo" key={chave}>
          {CAMPOS[chave].titulo}
          <select value={ajustes[chave]} onChange={event=>setAjustes(valor=>({...valor,[chave]:event.target.value}))}>
            {CAMPOS[chave].opcoes.map(item=><option value={item.value} key={item.value}>{item.label}</option>)}
          </select>
          <span className="dica">{CAMPOS[chave].dica}</span>
        </label>)}
      </div>
      <div className="linha" style={{justifyContent:'flex-end'}}>
        <button className="btn" disabled={salvando} onClick={()=>setIdEditando(null)}>Cancelar</button>
        <button className="btn primario" disabled={salvando||!nome.trim()} onClick={()=>void guardar()}>{salvando?'Salvando…':'Salvar minha predefinição'}</button>
      </div>
    </div>}
    {aviso && <p role="status" className="dica">{aviso}</p>}
    <span className="dica">A predefinição registra as escolhas solicitadas. Consulte o Inspector do perfil aberto para conferir as medições disponíveis.</span>
  </section>
}
