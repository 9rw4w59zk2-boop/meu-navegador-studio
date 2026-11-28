import {engineLabel} from '../shared/engine-label';
import {httpsAddress} from '../shared/address';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { labels, type Category, type Report, type Value } from '../shared/inspector';
import { inspectorSummaryJson } from '../shared/reference-catalog';
import type { CheckerVisit,ExternalMeasurement } from '../shared/external-inspector';
import { encodeReport } from '../main/inspector-report';
import { observationFrom, type Observation } from '../shared/observation';
import {measureReadback,type ReadbackRows} from './readback';
import { measure } from './measure';
import { measureLocalFonts, fontOutcome, type FontReadings } from './local-fonts';
import {restrictionReadings} from './restriction-readings';
import {restrictionLabels} from '../shared/api-restrictions';
import { graphicsComparison } from '../shared/graphics';
import { ExternalRegion } from './ExternalRegion';
import { DisplayComparison } from './DisplayComparison';
import { ActiveRtc, type ActiveResult } from './ActiveRtc';
import { IdentityComparison } from './IdentityComparison';
import {MediaSection} from './MediaSection';
import {observeMedia,type MediaRead,type MediaTrial} from './media';
import type {MediaKind} from '../shared/media';
import type { IdentitySnapshot } from '../shared/identity';
import { compareAgent, readAgent, type AgentComparison, type HeadersRead } from '../shared/browser-identity';

declare global { interface Window { openProfileChecker?(url:string):Promise<void>; inspectorObserved?(value: Observation): Promise<void>; inspectorExport: { observed(value: Observation): Promise<void>; save(report: Report): Promise<boolean>; identity(): Promise<IdentitySnapshot>; browserIdentity(): Promise<AgentComparison> } } }
const encoded = document.getElementById('root')?.dataset.measurement;
const external: ExternalMeasurement | undefined = encoded ? JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)))) : undefined;

function GlyphGeometry({restricted}:{restricted:boolean}) {
  const [sample,setSample]=useState<ReturnType<typeof measureRange>>();
  useEffect(()=>setSample(measureRange()),[restricted]);
  if(!sample)return null;
  const blocked=sample.rectangles===0 && sample.width===0 && sample.elementWidth>0;
  return <section><h3>Geometria de glifos Unicode</h3><p>Geometria nativa de seleção. {restricted && "Preferência antiga de restrição registrada."}
    Leitura · {sample.rectangles} retângulo(s), largura {sample.width} px. Elemento · {sample.elementWidth} px.
    Resultado · {blocked?'geometria de Range restrita':sample.width>0?'geometria disponível':'inconclusivo'}.</p></section>;
}

function measureRange() {
  const sample=document.createElement('span');
  sample.textContent='Á Ω Ж 漢 🙂';
  sample.style.cssText='position:absolute;left:0;top:0;white-space:pre;visibility:hidden;font:24px sans-serif';
  document.body.append(sample);
  try{
    const range=document.createRange();range.selectNodeContents(sample);
    return {rectangles:range.getClientRects().length,width:range.getBoundingClientRect().width,
      elementWidth:sample.getBoundingClientRect().width};
  }finally{sample.remove();}
}

type MeasuredFonts = {readings:FontReadings; result:string} | {readings:null; result:string};
type Trials=Partial<Record<MediaKind,MediaTrial>>;
async function exportExternal(report: Report, meta: ExternalMeasurement, active: ActiveResult|null, fonts:MeasuredFonts|null, browserIdentity:AgentComparison|null, media:MediaRead|null,trials:Trials, signals:ReadbackRows|null, locationPermission:string|null,checkerVisit:CheckerVisit|null) {
  const picker = (window as unknown as { showSaveFilePicker(options: object): Promise<FileSystemFileHandle> });
  try {
    const file = await picker.showSaveFilePicker({suggestedName:'fingerprint-' + meta.profileId + '.json',
      types:[{description:'JSON',accept:{'application/json':['.json']}}]});
    const writer = await file.createWritable();
    await writer.write(JSON.stringify({ measurement: {engine:meta.engine, version:meta.version, profileId:meta.profileId,
      source:meta.source, origin:location.origin, displayRequested:meta.requested.mode==='manual' ? meta.requested.display ?? null : null,
      launchControl:meta.launchControl??null,ipRegion:meta.ipRegion??null,dns:meta.dns??null,
      webRtcStartup:{requested:meta.requested.mode==='manual'?meta.requested.webRTC:'inherit',effective:meta.observedRTC,route:meta.rtcRoute},
      checkerVisit,nativeIdentityAtStartup:meta.nativeIdentity??null,
      glyphGeometry:{legacyRequested:meta.requested.mode==='manual' && !!meta.requested.restrictRangeRects,restricted:false,...measureRange()},
      nativePreferences:{sansFamily:meta.sansFamily??null,cookieControls:meta.cookieControls??null},
      tracking:{requested:meta.requested.mode==='manual'?meta.requested.dnt??null:null,javascript:navigator.doNotTrack,http:meta.receivedDnt??null},
      fallbackEncoding:meta.fallbackEncoding??null,peerConnectionBlocked:meta.peerConnectionBlocked??null,htmlSample:meta.htmlSample??null,uiLocale:meta.uiLocale??null,accessibility:{dark:matchMedia('(prefers-color-scheme: dark)').matches,
        reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches},
      userAgentVersion:{pinned:meta.requested.mode==='manual'?meta.requested.pinnedVersion??null:null,executed:meta.version,requested:meta.requested.mode==='manual' && meta.requested.fullUserAgent?'completa':'automática',
        javascript:browserIdentity?.javascript?.userAgent??null,http:browserIdentity?.negotiatedHeaders?.['user-agent']??null},
      readback:signals,geolocation:{requested:meta.requested.mode==='manual'?meta.requested.geolocation??'native':'native',observed:locationPermission},
      restrictions:restrictionReadings(meta.requested,report), displayAtStartup:meta.appliedDisplay, graphics:graphicsComparison(meta.requested,report,meta.graphicsAtStartup),
      fonts:{requested:meta.requested.mode==='manual'?meta.requested.fonts??'automatic':'automatic',atStartup:meta.fontsAtStartup,
        extraFonts:meta.requested.mode==='manual'?meta.requested.extraFonts??[]:[],startupSubstitution:meta.fontsSelectionConfirmed??null,...fonts}},
      browserIdentity, media:{requested:meta.media,virtualAudio:meta.requested.mode==='manual' && meta.requested.virtualCameras ? meta.requested.virtualAudio??{inputs:3,outputs:3}:null,virtualCameras:meta.requested.mode==='manual'?meta.requested.virtualCameras??null:null,observed:media,trials}, ...(active ? {activeWebRTC:active} : {}), ...JSON.parse(encodeReport(report)) },null,2));
    await writer.close();
    return true;
  } catch (error) { if (error instanceof DOMException && error.name === 'AbortError') return false; throw error; }
}
const statusLabel = { ok: 'Medido', partial: 'Parcial', unavailable: 'Indisponível', error: 'Erro' };
function display(v: Value): string {
  if (v === null) return 'Não informado';
  if (v === '') return 'Campo vazio';
  if (Array.isArray(v) && v.every(x => typeof x !== 'object')) return v.length ? v.join(', ') : 'Nenhum';
  return typeof v === 'object' ? JSON.stringify(v, null, 2) : String(v);
}
function Inspector() {
  const [checker,setChecker]=useState('https://coveryourtracks.eff.org/');
  const checkerURL=httpsAddress(checker);
  const [visit,setVisit]=useState<CheckerVisit|null>(null);
  useEffect(()=>{
    const update=(event:Event)=>setVisit((event as CustomEvent<CheckerVisit>).detail);
    window.addEventListener('perfil-verificador',update);
    return ()=>window.removeEventListener('perfil-verificador',update);
  },[]);
  const [signals,setSignals]=useState<ReadbackRows|null>(null);
  const [geo,setGeo]=useState<string|null>(null);
  const [report, setReport] = useState<Report>();
  const [media,setMedia]=useState<MediaRead|null>(null),[trials,setTrials]=useState<Trials>({});
  const [agent,setAgent]=useState<AgentComparison|null>(null);
  const [active,setActive] = useState<ActiveResult|null>(null);
  const [fonts,setFonts] = useState<MeasuredFonts|null>(null);
  const [identity, setIdentity] = useState<IdentitySnapshot>();
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [catalogSummary, setCatalogSummary] = useState('');
  async function run() {
    setBusy(true); setNotice(''); setCatalogSummary('');
    try {
      const measured = await measure();
      setAgent(null);
      if (external?.runtime) {
        const js=await readAgent().catch(()=>null);
        let received:HeadersRead|null=null;
        try {
          const response=await fetch('./agent.json',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(3000)});
          if(response.ok) received=await response.json();
        } catch { /* Show the remaining measurements if the observer is unavailable. */ }
        setAgent(compareAgent(external.runtime,js,external.initialHeaders??null,received));
      } else if (!external) {
        try { setAgent(await window.inspectorExport.browserIdentity()); }
        catch { setNotice('Coerência parcial. Falha ao abrir o observador local.'); }
      }
      if (external) {
        setMedia(await observeMedia().catch(()=>null));
        try {
          const readings = await measureLocalFonts();
          setFonts({readings,result:fontOutcome(readings,external.fontsAtStartup==='reduced',external.requested.mode==='manual'?external.requested.extraFonts:undefined)});
        } catch { setFonts({readings:null,result:'Falha na coleta de fontes'}); }
        try {
          const res=await fetch('./geometry.json',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(2000)});
          if (!res.ok) throw new Error();
          Object.assign(measured.categories.screen.values,await res.json());
        } catch { setNotice('Geometria medida. Consulta dos cabeçalhos indisponível.'); }
      }
      const observation = observationFrom(measured);
      if (external) {
        const rows=await measureReadback(external);
        setSignals(rows);
        observation.readback=Object.fromEntries(rows.filter(r=>r.repeat && r.compatible).map(r=>[r.key,'v2:'+r.first]));
        const permission=await navigator.permissions.query({name:'geolocation'}).catch(()=>null);
        setGeo(permission?.state??null);
      }
      try {
        if (external) await window.inspectorObserved?.(observation);
        else await window.inspectorExport.observed(observation);
      } catch { setNotice('Medição concluída. Falha ao atualizar a central.'); }
      setReport(measured);
      try { setIdentity(await window.inspectorExport?.identity()); }
      catch { setIdentity(undefined); setNotice('Comparação de identidade indisponível.'); }
    }
    catch { setNotice('Falha ao concluir a medição. Tente novamente.'); }
    finally { setBusy(false); }
  }
  useEffect(() => { void run(); }, []);
  async function save() {
    if (!report) return;
    setSaving(true);
    try { setNotice((external ? await exportExternal(report, external, active, fonts, agent,media,trials,signals,geo,visit) : await window.inspectorExport.save(report)) ? 'Relatório JSON salvo.' : 'Exportação cancelada.'); }
    catch { setNotice('Falha ao salvar o arquivo JSON.'); }
    finally { setSaving(false); }
  }
  function prepareCatalogSummary() {
    if (!report || busy) return;
    try { setCatalogSummary(inspectorSummaryJson(report, external?.version)); setNotice('Resumo preparado. Copie e cole no catálogo da central.'); }
    catch { setCatalogSummary(''); setNotice('Não foi possível preparar o resumo.'); }
  }
  async function copyCatalogSummary() {
    if (!catalogSummary) return;
    try { await navigator.clipboard.writeText(catalogSummary); setNotice('Resumo copiado. Cole-o em Configurações → Banco de referências de compatibilidade.'); }
    catch { setNotice('Cópia automática indisponível. Selecione o resumo e use Ctrl+C.'); }
  }
  const graphics = report && external && graphicsComparison(external.requested, report, external.graphicsAtStartup);
  const restrictions = report && external && restrictionReadings(external.requested,report);
  return <main className="inspector"><header><h1>Fingerprint Inspector</h1>
    <p>Leituras locais desta sessão do Chromium.</p></header>
    <div className="actions"><button onClick={run} disabled={busy || saving}>Medir novamente</button>
      <button onClick={save} disabled={!report || busy || saving}>Exportar JSON</button>
      <button onClick={prepareCatalogSummary} disabled={!report || busy || saving}>Preparar resumo para catálogo</button></div>
    {!!catalogSummary && !busy && <section className="catalog-transfer"><h2>Resumo de compatibilidade</h2><p>Somente versão, dia UTC, origem e estados das categorias. Nenhum identificador ou valor bruto será transferido. Cole em Configurações → Banco de referências de compatibilidade.</p><label htmlFor="catalog-summary">Resumo JSON</label><textarea id="catalog-summary" rows={6} readOnly value={catalogSummary} onFocus={event=>event.currentTarget.select()}/><div className="actions"><button type="button" onClick={()=>void copyCatalogSummary()}>Copiar resumo</button><button type="button" onClick={()=>setCatalogSummary('')}>Fechar</button></div></section>}
    <p role="status">{busy ? 'Medindo…' : notice || (report && 'Medição concluída às ' + new Date(report.measuredAt).toLocaleTimeString())}</p>
    {external && <section><h2>Chromium externo · {external.version}</h2><p>Perfil {external.profileId} · Inspector local do Chromium 160</p>
      {external.launchControl && <p>Laboratório instrumentado · CDP por pipe {external.launchControl.pipe?'ativo':'ausente'} · depuração por porta {external.launchControl.tcp?'ativa':'ausente'} · navigator.webdriver na abertura: {String(external.launchControl.webdriver)}.</p>}
      <p>{external.ipRegion?.language?'Idioma aplicado na abertura: '+external.ipRegion.language:external.requested.mode==='manual' && external.requested.languages.length?'Idiomas definidos no perfil.':'Idiomas nativos do navegador.'}</p>
      {external.nativeIdentity && <p>Antes da navegação · {external.nativeIdentity.platform}, Chromium {external.nativeIdentity.version}. HTTP e JavaScript confirmaram Chrome/{external.nativeIdentity.token} no observador local.</p>}
      {report && <GlyphGeometry restricted={external.requested.mode==='manual' && !!external.requested.restrictRangeRects}/>}
      {report && <ExternalRegion meta={external} report={report}/>}
      {report && <DisplayComparison meta={external} values={report.categories.screen.values}/>}
      {fonts && <section><h3>Fontes locais</h3>
        <p>Solicitada · {external.requested.mode==='manual' && external.requested.fonts==='reduced'?'Reduzida':'Automática'}.
          {' '}No lançamento · {external.fontsAtStartup==='reduced'?'Reduzida':external.fontsAtStartup==='automatic'?'Automática':'Indisponível'}.
          {external.fontsSelectionConfirmed && ' Substituição confirmada antes da navegação.'}</p>
        <p>{fonts.result}</p>
        {fonts.readings && <dl>
          <dt>Famílias opcionais · carregamento local observado</dt>
          <dd>{Object.entries(fonts.readings.optionalFamilies).map(([name,status])=>name+' · '+status).join(' / ')}</dd>
          <dt>Enumeração direta</dt><dd>{fonts.readings.enumeration.status} {fonts.readings.enumeration.names.join(', ')}</dd>
          <dt>FontFace local · Arial / Comic Sans MS / nome PostScript</dt>
          <dd>{[fonts.readings.local.allowed,fonts.readings.local.excluded,fonts.readings.local.alias].map(v=>v.status).join(' / ')}</dd>
          <dt>Canvas · largura em px de Arial / Comic Sans MS / substituição</dt>
          <dd>{Object.values(fonts.readings.family).map(v=>v.width.toFixed(2)).join(' / ')}</dd>
          <dt>Fonte web Ahem · URL local</dt><dd>{fonts.readings.web.status}</dd>
          <dt>Fonte web Ahem · FontFace com bytes da página</dt><dd>{fonts.readings.buffer.status}</dd>
        </dl>}
        <small>A consulta direta testa dois nomes quando a origem já tem permissão. Esta leitura cobre o documento do Inspector. No modo reduzido, o motor também restringe a exportação de coleções de fontes locais.</small>
      </section>}
      {signals && <section><h3>Leitura de imagem e áudio</h3>
        <table><thead><tr><th>Operação</th><th>Solicitado</th><th>Noise no lançamento</th><th>Observado</th><th>Repetição</th><th>Abertura anterior</th></tr></thead>
        <tbody>{signals.map(r=><tr key={r.key}><th>{{canvas:'Pixels Canvas 2D',audio:'Amostras offline',webglExport:'WebGL · readPixels e PNG'}[r.key]}</th>
          <td>{r.requested} {r.requestedPrecision}</td><td>{r.noiseAtStartup==null?'Não medido':r.noiseAtStartup?'Ligado':'Desligado'}</td>
          <td>{r.observed} {r.precision} · {r.first}{r.analyser && <div>Analisador · {r.analyser.state} · amostra {r.analyser.time ?? "—"} · DC {r.analyser.dcDb ?? "—"} dB · bytes {r.analyser.timeByte ?? "—"}/{r.analyser.dcByte ?? "—"} {r.analyser.bytesAgree===false?'(conversão divergente)':''}</div>}{r.pack && <div>PBO WebGL 2 · {r.pack.state}</div>}{r.texturePack && <div>Textura RGBA8 · {r.texturePack.state} · {r.texturePack.direct?.join(', ')}</div>}{r.renderbufferPack && <div>Renderbuffer RGBA8 · {r.renderbufferPack.state} · {r.renderbufferPack.direct?.join(', ')}</div>}</td><td>{r.repeat?'Estável':'Inconclusivo'}</td>
          <td>{r.previousMatch==null?'Sem comparação':r.previousMatch?'Igual':'Diferente'}</td></tr>)}</tbody></table>
        <small>Referência de dois pixels opacos e quatro amostras. A comparação usa a última medição salva antes de abrir o processo atual. Exportações podem perder precisão.</small>
        {external.ipRegion && <p>Região consultada em {external.ipRegion.observer} · {external.ipRegion.at}. {external.ipRegion.language && <>Idioma de conteúdo {external.ipRegion.language} · </>}Fuso recebido {external.ipRegion.zone??'não solicitado'} · posição aproximada {external.ipRegion.position?'aplicada':'não solicitada'}.</p>}
        {external.dns?.custom && <p>DNS sobre HTTPS · modo nativo {external.dns.mode}. O Inspector usa loopback e não produz consulta DNS para esta medição.</p>}
        <p>Consultas CSS · Tema escuro {matchMedia('(prefers-color-scheme: dark)').matches?'sim':'não'} · Movimento reduzido {matchMedia('(prefers-reduced-motion: reduce)').matches?'sim':'não'}</p>
        {external.fallbackEncoding && <p>Codificação de último recurso · {external.fallbackEncoding} (preferência nativa). HTML sem charset · {external.htmlSample?.encoding ?? 'sem medição'} · byte E9 · {external.htmlSample?.text ?? '—'}</p>}
        {external.uiLocale && <p>Idioma da interface do Chromium · {external.uiLocale.language} · {external.uiLocale.title} (chrome://settings)</p>}
        <p>Versão no User-Agent · {external.requested.mode==='manual' && external.requested.fullUserAgent?'completa':'automática'} · leitura JavaScript {navigator.userAgent.match(/Chrome\/([\d.]+)/)?.[1] ?? 'indisponível'}</p>
        {external.sansFamily!==undefined && <p>Fonte sans-serif do script comum · {external.sansFamily} (preferência nativa).</p>}
        {external.cookieControls!==undefined && <p>Cookies de terceiros · preferência nativa {external.cookieControls===1?'bloquear':'padrão restaurado'}.</p>}
        <p>Do Not Track · JavaScript {navigator.doNotTrack??'ausente'} · Cabeçalho recebido {external.receivedDnt??'ausente'}</p>
        <p>Geolocalização · Política do perfil {external.requested.mode==='manual' && external.requested.geolocation
          ? {ask:'Perguntar',allow:'Permitir',block:'Bloquear'}[external.requested.geolocation] : 'Nativa'}.
          Permissão na origem do Inspector · {geo??'Não medida'}</p>
      </section>}
      {restrictions && <section><h3>Restrições de APIs</h3><table>
        <thead><tr><th>Operação e contextos medidos</th><th>Configuração</th><th>Observado</th><th>Resultado</th></tr></thead>
        <tbody>{restrictions.map(row=><tr key={row.key}>
          <th>{restrictionLabels[row.key]}</th><td>{row.requested?'Restrita':'Sem bloqueio'}</td><td>{row.observed}</td><td>{row.result}</td>
        </tr>)}</tbody></table><small>O Inspector mede a janela e o worker dedicado. Os ensaios do laboratório cobrem também iframes e workers compartilhado e de serviço.</small>
        <p><a href="./compatibilidade/index.html" target="_blank" rel="noreferrer">Abrir testes locais de compatibilidade</a></p></section>}
      <section><h3>Verificação externa</h3>
        <label>Verificador de privacidade<select value={['https://coveryourtracks.eff.org/','https://iphey.com/','https://pixelscan.net/fingerprint-check'].includes(checker)?checker:'custom'}
          onChange={e=>setChecker(e.target.value==='custom'?'':e.target.value)}>
          <option value="https://coveryourtracks.eff.org/">Cover Your Tracks (EFF)</option><option value="https://iphey.com/">IPhey</option>
          <option value="https://pixelscan.net/fingerprint-check">Pixelscan</option>
          <option value="custom">Outro endereço HTTPS</option></select></label>
        <label>Endereço HTTPS do verificador<input type="url" value={checker} onChange={e=>setChecker(e.target.value)}/></label>
        <p>O verificador e os domínios usados por ele recebem as solicitações pela rota deste perfil. O resultado aparece no site.</p>
        {visit && <p><output aria-label="Visita do verificador">{visit.origin} · {visit.state}{visit.http!==null?' · HTTP '+visit.http:''}</output></p>}
        {checkerURL?<a href={checkerURL.href} target="_blank" rel="noreferrer noopener" onClick={e=>{
          if(!window.openProfileChecker || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)return;
          e.preventDefault();
          void window.openProfileChecker(checkerURL.href).catch(()=>setNotice('Falha ao abrir o verificador do perfil.'));
        }}>Abrir verificador em {checkerURL.hostname}</a>:
          <small>Informe uma URL HTTPS sem credenciais.</small>}
      </section>
      {graphics && <section><h3>Informações gráficas</h3>
        <p>Referência de WebGL e WebGPU · {graphics.reference.label} ({({real:'real',manual:'manual',automatic:'automática'} as const)[graphics.reference.mode]})</p>
        {graphics.reference.id && <table>
          <caption>Dimensão máxima de textura 2D em pixels</caption>
          <thead><tr><th>API</th><th>{graphics.referenceKind === 'target' ? 'Alvo mínimo do projeto' : 'Medição arquivada'}</th><th>Leitura atual</th></tr></thead>
          <tbody>{[...graphics.webglTextureSizes, {api:'webgpu' as const, ...graphics.textureDimension2D}].map(row =>
            <tr key={row.api}><th>{{webgl:'WebGL 1',webgl2:'WebGL 2',webgpu:'WebGPU'}[row.api]}</th>
              <td>{row.expected ?? 'Sem medição'}</td><td>{row.observed ?? 'Indisponível'}</td></tr>)}</tbody>
        </table>}
        <p>Política configurada · {graphics.configured}</p>
        {graphics.metadata.map(row=><p key={row.api}>{row.api} · {row.requested} · fabricante {row.vendor===null?'indisponível':row.vendor||'vazio'} · renderizador {row.renderer===null?'indisponível':row.renderer||'vazio'} · {row.unmaskedVendor!==null && <>extensão · {row.unmaskedVendor} / {row.unmaskedRenderer} · </>}{row.result}</p>)}
        <dl>{[['WebGL 1',graphics.webgl],['WebGL 2',graphics.webgl2],['WebGPU',graphics.webgpu]].map(([name,result])=>
          <div key={name}><dt>{name}</dt><dd>{result}</dd></div>)}</dl>
        <p>As categorias WebGL e WebGPU detalham as leituras. Os recursos e limites mostrados dependem dos contextos e adaptadores disponíveis.</p>
      </section>}
      <ActiveRtc meta={{requestedPolicy:external.requested.mode==='manual'?external.requested.webRTC:'inherit',
        policy:external.observedRTC,route:external.rtcRoute??'desconhecida',blocked:!!external.peerConnectionBlocked}} report={active} onResult={setActive}/>
      {external.media && <MediaSection virtualAudio={external.requested.mode==='manual'?external.requested.virtualAudio:undefined} virtualCameras={external.requested.mode==='manual'?external.requested.virtualCameras:undefined} policy={external.media} reading={media} trials={trials}
        onTrial={v=>{setTrials(old=>({...old,[v.kind]:v}));setMedia(v.after);}}/>}
    </section>}
    {report && identity && <IdentityComparison snapshot={identity} report={report}/>}
    {report && <section aria-label="Resultados">{(Object.keys(labels) as Category[]).map(key => {
      const reading = report.categories[key];
      const restriction = key === 'canvas' ? 'canvasReadback' : key === 'audio' ? 'offlineAudio' : undefined;
      const denied = restrictions?.some(item => item.key === restriction && item.result === 'Compatível com a restrição');
      return <details key={key} data-category={key}><summary>{labels[key]} <span>{key==='agent' ? agent?.result??'Parcial' : denied ? 'Restrição observada' : statusLabel[reading.status]}</span></summary>
        {key==='agent' && <section className="comparison"><h3>Coerência do navegador</h3>
          {agent ? <><p>{agent.result} · {agent.divergent} divergência(s) · {engineLabel(agent.runtime.engine)} · Chromium {agent.runtime.version}</p>
            <p>Perfil {agent.runtime.profileId}<br/>{agent.runtime.executable}<br/>{agent.runtime.source}</p>
            <p>{agent.runtime.engine==='electron'?'Página de medição na sessão Electron deste perfil.':'Documento do Inspector no Chromium 160.'} {agent.negotiation}</p>
            <p>O resultado cobre os campos medidos nesta origem.</p>
            <dl>{agent.rows.map(r=><div key={r.field}><dt>{r.field} · {r.result}</dt>
              <dd>{r.source}<br/>Observado: {JSON.stringify(r.observed)}<br/>Referência: {JSON.stringify(r.reference)}<br/>{r.reason}</dd></div>)}</dl>
          </>:<p>Parcial · coleta do motor ou do observador indisponível.</p>}</section>}
        {reading.note && <p>{reading.note}</p>}
        <dl>{Object.entries(reading.values).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{display(value)}</dd></div>)}</dl>
      </details>;
    })}</section>}
  </main>;
}
createRoot(document.getElementById('root')!).render(<Inspector/>);
