import {useEffect,useState} from 'react';
import type {CatalogChoice,PoolResult,ManualFieldPlan} from '../shared/fingerprint-pool';

export function FingerprintCatalog({engine,choice,onChange,quantity=1,individual=false,workspace='normal'}:{
  engine:string;choice?:CatalogChoice;onChange:(v:CatalogChoice|undefined,manual?:ManualFieldPlan)=>void;quantity?:number;individual?:boolean;workspace?:'normal'|'advanced';
}){
  const [result,setResult]=useState<PoolResult>(),[error,setError]=useState(''),[attempt,retry]=useState(0);
  const [query,setQuery]=useState(''),[page,setPage]=useState(0);
  const active=!!choice;
  useEffect(()=>{
    let current=true;setResult(undefined);setError('');
    if(active)window.desktop.checkFingerprintCatalog(engine,workspace).then(r=>{if(current)setResult(r);},
      ()=>{if(current)setError('O motor não confirmou a medição local. Confira a instalação e tente novamente.');});
    return ()=>{current=false;};
  },[active,engine,workspace,attempt]);
  const selected=choice?.mode==='manual'?result?.eligible.find(e=>e.id===choice.id):undefined;
  const normalizedQuery=query.trim().toLowerCase();
  const matches=result?.manualOnly
    ? result.eligible.filter(e=>!normalizedQuery||e.id.toLowerCase().includes(normalizedQuery)||
        e.label.toLowerCase().includes(normalizedQuery)||
        !!e.graphics?.renderer.toLowerCase().includes(normalizedQuery))
    : result?.eligible??[];
  const pages=Math.max(1,Math.ceil(matches.length/100));
  const currentPage=Math.min(page,pages-1);
  const visible=result?.manualOnly?matches.slice(currentPage*100,(currentPage+1)*100):matches;
  return <div className="campo"><label>Fingerprint do catálogo<select aria-label="Fingerprint do catálogo" value={choice?.mode??'none'} onChange={e=>{
    const mode=e.target.value;onChange(mode==='manual'?{mode,id:'',...(result?.manualOnly?{source:'expanded' as const}:{})}:mode==='auto'?{mode,...(result?.manualOnly?{source:'expanded' as const}:{})}:undefined);
  }}><option value="none">Usar configuração do perfil</option><option value="auto">Fingerprint automática</option><option value="manual">Fingerprint manual</option></select></label>
    {active&&<><small>O catálogo usa os gráficos do motor e configura o tamanho da janela. O monitor permanece nativo.</small><small>{error || (result?result.eligible.length+' de '+result.total+' referências de janela · '+result.distinct+' configurações distintas nos campos do catálogo e '+result.distinctWindows+' tamanhos de janela no Chromium '+result.version+'.':'Conferindo o motor em uma janela local temporária…')}</small>
      {result&&<details><summary>Auditoria de versões do catálogo</summary>
        <p>Versões registradas no arquivo de origem: {Object.entries(result.historicalMajorCounts)
          .sort(([a],[b])=>Number(a)-Number(b)).map(([major,count])=>'Chrome '+major+': '+count).join(' · ') || 'nenhuma identificada'}.</p>
        <small>Motor medido: Chromium {result.version}. Versões históricas são referências do arquivo, não versões instaladas. A medição compara o User-Agent HTTP e JavaScript, Client Hints e capacidades disponíveis; não garante equivalência entre navegadores de versões diferentes.</small>
      </details>}
      {result?.manualOnly && <small role="status">Catálogo ampliado: dados históricos sem medição. User-Agent 130–142 é referência; o navegador usa a versão nativa 160. Normal: 1 perfil experimental; Avançado: até 10 em lote. WebGPU ainda exige conferência real.</small>}
      {result && !result.supportsIndividualHardware && <small role="status">Neste modo do Chromium {result.version.split('.')[0]}, o catálogo só configura a janela. CPU e memória permanecem nos valores do motor. Medição local: {result.native.cpu} CPUs e {result.native.ram} GiB.</small>}
      {result&&individual&&result.supportsIndividualHardware&&<small>Seleção individual de CPU e memória: {result.manualRecords} registros, {result.manualPairs} pares de limites.</small>}
      {result&&<small>A organização em grade pode redimensionar a janela depois de aberta.</small>}
      {error&&<button type="button" onClick={()=>retry(n=>n+1)}>Tentar novamente</button>}
      {result?.manualOnly&&choice?.mode==='manual'&&<label>Buscar registro<input type="search" value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}} placeholder="ID, CPU, RAM ou renderizador"/></label>}
      {result&&choice?.mode==='manual'&&result.eligible.length>0&&<label>Registro<select aria-label="Registro" value={choice.id} onChange={e=>onChange({mode:'manual',id:e.target.value,...(result.manualOnly?{source:'expanded' as const}:{})},result.eligible.find(row=>row.id===e.target.value)?.manual)}><option value="">Escolher registro</option>
        {selected && !visible.some(row=>row.id===selected.id) && <option value={selected.id}>{selected.label}</option>}
        {visible.map(row=><option value={row.id} key={row.id}>{result.supportsIndividualHardware ? row.label : row.id+' · janela '+row.windowSize.replace('x','×')}</option>)}</select></label>}
      {result?.manualOnly&&choice?.mode==='manual'&&<div className="catalog-pages">
        <small>Exibindo {visible.length} de {matches.length} · Página {currentPage+1} de {pages}</small>
        <button type="button" disabled={currentPage===0} onClick={()=>setPage(0)}>Primeira</button>
        <button type="button" disabled={currentPage===0} onClick={()=>setPage(v=>Math.max(0,v-1))}>Anterior</button>
        <button type="button" disabled={currentPage>=pages-1} onClick={()=>setPage(v=>Math.min(pages-1,v+1))}>Próxima</button>
        <button type="button" disabled={currentPage>=pages-1} onClick={()=>setPage(pages-1)}>Última</button>
      </div>}
      {result?.supportsIndividualHardware&&selected?.manual&&<small>{selected.manual.issues.length?selected.manual.issues.join(' · '):individual?
        'Ao criar este perfil, a página poderá ler até '+selected.manual.requested.cpu+' CPU e '+selected.manual.requested.memory+' GiB.':
        'Nesta tela a referência conserva as políticas de hardware do perfil.'}</small>}
      {result&&quantity>result.distinct&&choice?.mode==='auto'&&<small role="status">O lote pede {quantity} perfis, mas há {result.distinct} {result.distinct===1?'configuração disponível':'configurações disponíveis'} para seleção automática. Tamanhos de janela diferentes não aumentam esse total.</small>}
      {result&&quantity>1&&choice?.mode==='manual'&&<small>Para escolher um registro específico, crie um perfil por vez.</small>}
      {result&&Object.keys(result.counts).length>0&&<details><summary>Motivos de exclusão</summary><ul>{Object.entries(result.counts).map(([why,n])=><li key={why}>{why} · {n}</li>)}</ul></details>}
    </>}
  </div>;
}
