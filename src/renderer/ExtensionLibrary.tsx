import {useEffect,useState} from 'react';
import {Card} from './editor-controls';

export function ExtensionLibrary({profile,selected,select}:{profile?:string;selected:string[];select:(ids:string[])=>void}){
  const api=window.desktop.profiles;
  const [rows,setRows]=useState<Awaited<ReturnType<typeof api.extensionLibrary>>>([]);
  const [query,setQuery]=useState(''),[id,setId]=useState(''),[name,setName]=useState('');
  const [note,setNote]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{
    let live=true;
    api.extensionLibrary(profile).then(items=>{
      if(!live)return;
      setRows(items);if(profile)select(items.filter(row=>row.assigned).map(row=>row.id));
    }).catch(()=>{if(live)setNote('Falha ao consultar a biblioteca.');});
    return ()=>{live=false;};
  },[profile,select,api]);
  async function run(action:()=>Promise<void>){
    setBusy(true);setNote('');
    try{await action();}catch(e){setNote(e instanceof Error?e.message:'Operação indisponível.');}
    finally{setBusy(false);}
  }
  let storeId=id.trim();
  if(storeId.startsWith('https://')){
    try{
      const url=new URL(storeId),match=/^\/detail\/(?:[^/]+\/)?([a-p]{32})\/?$/.exec(url.pathname);
      storeId=url.origin==='https://chromewebstore.google.com'&&!url.username&&!url.password&&match?match[1]:'';
    }catch{storeId='';}
  }
  return <Card title="Biblioteca de extensões"><small>Selecione as extensões desejadas. A instalação e a revisão de permissões ocorrem na loja, dentro do perfil.</small>
    <div className="extension-list library-list"><div><span>Extensão</span><span>Referência</span></div>{!rows.length&&<p>Nenhuma extensão cadastrada na biblioteca.</p>}</div>
    <label>Pesquisar na biblioteca<input value={query} onChange={e=>setQuery(e.target.value)}/></label>
    {rows.filter(row=>(row.name+' '+row.id).toLowerCase().includes(query.trim().toLowerCase())).map(row=><div key={row.id}>
      <label><input type="checkbox" disabled={busy} checked={selected.includes(row.id)} onChange={e=>select(e.target.checked?[...selected,row.id]:selected.filter(id=>id!==row.id))}/>{row.name}</label>
      {profile&&row.assigned&&<button type="button" disabled={busy} onClick={()=>run(()=>api.visitExtension(profile,row.id))}>Abrir na loja deste perfil</button>}
      {!row.assigned&&!selected.includes(row.id)&&<button type="button" disabled={busy} onClick={()=>run(async()=>{
        await api.forgetExtension(row.id);setRows(await api.extensionLibrary(profile));setNote('Referência removida da biblioteca.');
      })}>Remover referência</button>}
    </div>)}
    {profile&&<button type="button" disabled={busy} onClick={()=>run(async()=>{await api.assignExtensions(profile,selected);setRows(await api.extensionLibrary(profile));setNote('Seleção salva.');})}>Salvar seleção de extensões</button>}
    <details><summary>Adicionar referência da Chrome Web Store</summary><label>Nome<input value={name} maxLength={100} onChange={e=>setName(e.target.value)}/></label>
      <label>Link da Chrome Web Store ou ID<input value={id} maxLength={2048} onChange={e=>setId(e.target.value.trim())}/></label>
      <button type="button" disabled={busy||!name.trim()||!/^[a-p]{32}$/.test(storeId)} onClick={()=>run(async()=>{
        await api.registerExtension(storeId,name);setRows(await api.extensionLibrary(profile));setId('');setName('');
      })}>Guardar na biblioteca</button></details>{note&&<p role="status">{note}</p>}</Card>;
}
