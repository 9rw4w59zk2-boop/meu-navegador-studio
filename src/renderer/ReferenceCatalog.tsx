import { useState, type ChangeEvent } from 'react';
import { labels, type Category } from '../shared/inspector';
import { addReference, catalogFileLimit, catalogLimit, catalogStorageKey, counts, decodeCatalog, encodeCatalog, referenceCategories, parseReferenceImport, categoryCoverage, compareReferences, engineKey, filterReferences, referenceKey, type ReferenceEntry, type ReferenceStatus } from '../shared/reference-catalog';

const names: Record<ReferenceStatus, string> = {ok: 'Medido', partial: 'Parcial', unavailable: 'Indisponível', error: 'Erro'};
function readLocal(): {entries: ReferenceEntry[]; error: string} {
  try {
    const value = localStorage.getItem(catalogStorageKey);
    return {entries: value ? decodeCatalog(JSON.parse(value)) : [], error: ''};
  } catch { return {entries: [], error: 'Não foi possível ler o catálogo local. Nenhum registro existente será sobrescrito.'}; }
}
function engineName(entry: ReferenceEntry) {
  return (entry.engine === 'privacy160' ? 'Chromium 160' : 'Motor não informado') + (entry.version ? ` · ${entry.version}` : ' · versão não informada');
}
function sourceName(entry: ReferenceEntry) { return entry.source === 'inspector-normal' ? 'Abertura normal · leitura limitada' : 'Inspector JSON'; }
function entryName(entry: ReferenceEntry, index: number) {
  return `#${index + 1} · ${entry.day} · ${engineName(entry)} · ${sourceName(entry)}`;
}
function EntrySummary({entry}: {entry: ReferenceEntry}) {
  const totals = counts(entry);
  return <><div className="reference-meta"><strong>{entry.engine === 'privacy160' ? 'Chromium 160' : 'Motor não informado'}{entry.version ? ' · ' + entry.version : ''}</strong><span>{entry.day} · {sourceName(entry)}</span></div>
    <div className="reference-counts">{Object.entries(totals).map(([k,v]) => <span key={k}>{v} {names[k as ReferenceStatus]}</span>)}</div>
    <details><summary>Ver categorias</summary><div className="reference-categories">{referenceCategories.map(k => <div key={k}><span>{labels[k]}</span><strong>{names[entry.categories[k]]}</strong></div>)}</div></details></>;
}
export function ReferenceCatalog() {
  const [initial,setInitial] = useState(readLocal);
  const [entries, setEntries] = useState(initial.entries);
  const [pending, setPending] = useState<ReferenceEntry[]>([]);
  const [error, setError] = useState(initial.error);
  const [notice, setNotice] = useState('');
  const [exportText, setExportText] = useState('');
  const [busy, setBusy] = useState(false);
  const [exporting,setExporting]=useState(false);
  const [engineFilter, setEngineFilter] = useState('all');
  const [outcomeFilter, setOutcomeFilter] = useState<ReferenceStatus | 'all'>('all');
  const [pasteText, setPasteText] = useState('');
  const [sourceFilter,setSourceFilter] = useState<ReferenceEntry['source']|'all'>('all');
  const [categoryFilter,setCategoryFilter] = useState<Category|'all'>('all');
  const [from,setFrom] = useState('');
  const [to,setTo] = useState('');
  const invalidPeriod = !!from && !!to && from > to;
  const [beforeKey, setBeforeKey] = useState('');
  const [afterKey, setAfterKey] = useState('');
  const [onlyChanges, setOnlyChanges] = useState(false);
  const engines = new Map(entries.map(entry => [engineKey(entry), engineName(entry)]));
  const visible = invalidPeriod ? [] : filterReferences(entries, engineFilter, outcomeFilter, {source:sourceFilter,category:categoryFilter,from,to}).sort((a,b)=>b.day.localeCompare(a.day));
  const before = entries.find(entry => referenceKey(entry) === beforeKey);
  const after = entries.find(entry => referenceKey(entry) === afterKey);
  const comparison = before && after && beforeKey !== afterKey ? compareReferences(before, after) : null;
  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    setPending([]); setError(''); setNotice(''); setBusy(true);
    try {
      if (!file) return;
      if (file.size > catalogFileLimit) throw Error('Arquivo acima de 2 MB.');
      setPending(parseReferenceImport(await file.text()));
      setPasteText('');
    } catch (e) { setError(e instanceof SyntaxError ? 'JSON inválido.' : e instanceof Error ? e.message : 'Falha ao ler arquivo.'); }
    finally { setBusy(false); }
  }
  function previewPaste() {
    setPending([]); setError(''); setNotice('');
    try { setPending(parseReferenceImport(pasteText)); setPasteText(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Falha ao ler resumo.'); }
  }
  async function exportFile(rows:ReferenceEntry[]){
    setExporting(true);setError('');setNotice('');
    try{const saved=await window.desktop.exportReferenceCatalog(encodeCatalog(rows));setNotice(saved?'Resumo salvo em um novo arquivo JSON.':'Exportação cancelada.');}
    catch{setError('Não foi possível salvar o arquivo. Escolha um novo arquivo JSON em uma pasta acessível.');}
    finally{setExporting(false);}
  }
  function reloadCatalog(){
    const next=readLocal();setInitial(next);setEntries(next.entries);setPending([]);setBeforeKey('');setAfterKey('');setExportText('');setError(next.error);setNotice(next.error?'':'Catálogo relido.');
  }
  function persist(next: ReferenceEntry[]) {
    if (initial.error) { setError(initial.error); return false; }
    try {
      const latest=readLocal();
      if(latest.error||encodeCatalog(latest.entries)!==encodeCatalog(entries)){
        setError('O catálogo mudou ou ficou ilegível. Recarregue antes de salvar. Nenhum registro foi sobrescrito.');return false;
      }
      localStorage.setItem(catalogStorageKey, encodeCatalog(next));
    }
    catch { setError('Não foi possível salvar o catálogo local. Nada foi alterado.'); return false; }
    setEntries(next);
    if (!next.some(e => engineKey(e) === engineFilter)) setEngineFilter('all');
    if (!next.some(e => referenceKey(e) === beforeKey)) setBeforeKey('');
    if (!next.some(e => referenceKey(e) === afterKey)) setAfterKey('');
    setExportText(''); setError(''); return true;
  }
  function save() {
    try {
      const next = pending.reduce(addReference, entries);
      if (persist(next)) { setNotice(`${next.length - entries.length} novo(s) resumo(s) salvo(s).`); setPending([]); }
    } catch (e) { setError(e instanceof Error ? e.message : 'Falha ao importar.'); }
  }
  return <section className="reference-catalog" aria-labelledby="reference-title">
    <h2 id="reference-title">Banco de referências de compatibilidade</h2>
    <p>Histórico local das medições do Inspector. Importe relatórios de máquinas e perfis que você tem autorização para testar. O catálogo guarda apenas versão, dia e estado das categorias; não guarda valores brutos, identificadores, hashes, IPs, cookies ou credenciais.</p>
    <p className="reference-disclaimer">“Medido” indica leitura disponível, não ausência de vazamentos nem aprovação em serviços externos. Este catálogo não altera a identidade dos perfis.</p>
    <div className="reference-actions"><label>Importar relatório ou catálogo JSON<input type="file" accept=".json,application/json" disabled={busy || !!initial.error} onChange={choose}/></label>
      <button type="button" className="secondary" disabled={!entries.length||exporting} onClick={()=>void exportFile(entries)}>{exporting?'Salvando…':'Salvar arquivo JSON'}</button><button type="button" className="secondary" disabled={!entries.length} onClick={()=>setExportText(encodeCatalog(entries))}>Copiar resumo JSON</button><button type="button" className="secondary" disabled={busy||exporting} onClick={reloadCatalog}>Recarregar catálogo</button></div>
    <details className="reference-analysis"><summary>Colar resumo do Inspector</summary>
      <p>No Inspector, escolha “Preparar resumo para catálogo”, copie o JSON resumido e cole aqui. Nenhum dado bruto é necessário.</p>
      <label>Resumo JSON<textarea rows={5} value={pasteText} spellCheck={false} autoComplete="off" onChange={event=>setPasteText(event.target.value)} placeholder="Cole o resumo JSON aqui" disabled={busy || !!initial.error}/></label>
      <div className="reference-actions"><button type="button" className="secondary" disabled={!pasteText.trim() || busy || !!initial.error} onClick={previewPaste}>Conferir resumo</button><button type="button" className="secondary" disabled={!pasteText} onClick={()=>setPasteText('')}>Limpar</button></div>
    </details>
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    {!!pending.length && <div className="reference-preview"><h3>Prévia da importação · {pending.length} registro(s)</h3><EntrySummary entry={pending[0]}/>{pending.length>1 && <p>Os demais resumos também serão importados, sem valores brutos.</p>}
      <div className="reference-actions"><button type="button" className="secondary" onClick={save}>Salvar no catálogo</button><button type="button" className="secondary" onClick={()=>setPending([])}>Cancelar</button></div></div>}
    {!!exportText && <div className="reference-preview"><label>Resumo para backup (selecione e copie)<textarea readOnly rows={8} value={exportText} onFocus={event=>event.currentTarget.select()}/></label><button type="button" className="secondary" onClick={()=>setExportText('')}>Fechar resumo</button></div>}
    <h3>Referências registradas · {entries.length}/{catalogLimit}</h3>
    {!entries.length && <p>Nenhuma referência importada. Exporte um relatório JSON do Inspector e selecione o arquivo acima.</p>}
    {!!entries.length && <>
      <div className="reference-toolbar">
        <label>Motor e versão<select value={engineFilter} onChange={event=>setEngineFilter(event.target.value)}><option value="all">Todos os motores</option>{Array.from(engines, ([key, name])=><option key={key} value={key}>{name}</option>)}</select></label>
        <label>Estado presente no relatório<select value={outcomeFilter} onChange={event=>setOutcomeFilter(event.target.value as ReferenceStatus | 'all')}><option value="all">Todos os estados</option>{Object.entries(names).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></label>
        <label>Origem<select value={sourceFilter} onChange={event=>setSourceFilter(event.target.value as ReferenceEntry['source']|'all')}><option value="all">Todas</option><option value="inspector-json">Inspector JSON</option><option value="inspector-normal">Abertura normal</option></select></label>
        <label>Categoria do estado<select value={categoryFilter} disabled={outcomeFilter==='all'} onChange={event=>setCategoryFilter(event.target.value as Category|'all')}><option value="all">Qualquer categoria</option>{referenceCategories.map(key=><option key={key} value={key}>{labels[key]}</option>)}</select></label>
        <label>De (UTC)<input type="date" value={from} onChange={event=>setFrom(event.target.value)}/></label>
        <label>Até (UTC)<input type="date" value={to} onChange={event=>setTo(event.target.value)}/></label>
        <button type="button" className="secondary" onClick={()=>{setEngineFilter('all');setOutcomeFilter('all');setSourceFilter('all');setCategoryFilter('all');setFrom('');setTo('');}}>Limpar filtros</button>
        <button type="button" className="secondary" disabled={!visible.length} onClick={()=>setExportText(encodeCatalog(visible))}>Exportar filtrados</button>
      </div>
      {invalidPeriod && <p role="alert">A data inicial não pode ser posterior à final.</p>}
      <p role="status">{visible.length} de {entries.length} resumos exibidos.</p>
      {!!visible.length && <details className="reference-analysis"><summary>Cobertura por categoria · resumos filtrados</summary>
        <p>Contagem de estados nos resumos distintos importados, não de testes aprovados nem de dispositivos únicos.</p>
        <div className="reference-table-wrap"><table className="reference-table"><thead><tr><th>Categoria</th>{Object.values(names).map(name=><th key={name}>{name}</th>)}</tr></thead><tbody>{categoryCoverage(visible).map(row=><tr key={row.category}><th scope="row">{labels[row.category]}</th><td>{row.ok}</td><td>{row.partial}</td><td>{row.unavailable}</td><td>{row.error}</td></tr>)}</tbody></table></div>
      </details>}
      <details className="reference-analysis"><summary>Comparar dois relatórios</summary>
        <p>Compare a disponibilidade das medições, não os valores de identidade. Não constitui uma avaliação de anonimato.</p>
        <div className="reference-toolbar">{([{label:'Relatório A',value:beforeKey,set:setBeforeKey},{label:'Relatório B',value:afterKey,set:setAfterKey}]).map(item=><label key={item.label}>{item.label}<select value={item.value} onChange={event=>item.set(event.target.value)}><option value="">Selecionar resumo</option>{entries.map((entry,index)=><option key={referenceKey(entry)} value={referenceKey(entry)}>{entryName(entry,index)}</option>)}</select></label>)}</div>
        {before && after && beforeKey===afterKey && <p>Selecione dois resumos distintos.</p>}
        {comparison && <><p>{comparison.sameEngineVersion ? 'Mesma versão de motor informada.' : 'Motor ou versão diferente ou desconhecida; considere essa limitação.'} Nenhuma mudança de estado prova, por si só, uma regressão. {before!.source !== after!.source ? 'As origens são diferentes; a cobertura da abertura normal é limitada.' : ''}</p>
          <label className="reference-check"><input type="checkbox" checked={onlyChanges} onChange={event=>setOnlyChanges(event.target.checked)}/>Mostrar somente mudanças</label>
          <p>{comparison.rows.filter(row=>row.changed).length} de {comparison.rows.length} categorias com estado diferente.</p>
          <div className="reference-table-wrap"><table className="reference-table"><thead><tr><th>Categoria</th><th>Relatório A</th><th>Relatório B</th></tr></thead><tbody>{comparison.rows.filter(row=>!onlyChanges || row.changed).map(row=><tr key={row.category} data-changed={row.changed}><th scope="row">{labels[row.category]}</th><td>{names[row.before]}</td><td>{names[row.after]}</td></tr>)}</tbody></table></div></>}
      </details>
    </>}
    {!!entries.length && !visible.length && <p>Nenhum resumo corresponde aos filtros.</p>}
    <div className="reference-list">{visible.map(entry=><article key={referenceKey(entry)} className="reference-entry"><EntrySummary entry={entry}/><button type="button" className="secondary" disabled={!!initial.error} onClick={()=>{
      if(window.confirm('Remover somente este resumo do catálogo local?')) { if(persist(entries.filter(e=>referenceKey(e)!==referenceKey(entry))))setNotice('Resumo removido. Nenhum perfil foi alterado.'); }
    }}>Remover resumo</button></article>)}</div>
  </section>;
}
