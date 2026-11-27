import {Card,Choices,More} from './editor-controls';
import { useEffect, useState, useImperativeHandle, useRef, type Ref, type FormEvent } from 'react';
import type { ProfileView } from '../shared/profiles';
import type { CredentialChoice, ParsedProxy, ProxyDraft, DraftRoute, StartupRoute, ProxyEndpoint, ProxyResult, ProxyView, ProxyScheme } from '../shared/proxy';

export function ProxyEditor({ profile, done, workingChanged, draftChanged, draft, routeChanged }: { draft?:Ref<{read():ProxyDraft}>; routeChanged?(active:boolean):void; profile: ProfileView; done(): void; draftChanged(value:boolean):void; workingChanged(value:boolean): void }) {
  const saved = profile.proxy;
  const [observer,setObserver]=useState(profile.ipObserver??'');
  const [scheme, setScheme] = useState<ProxyScheme | ''>(saved?.scheme ?? '');
  const [host, setHost] = useState(saved?.host ?? '');
  const [port, setPort] = useState(String(saved?.port ?? ''));
  const [choice, setChoice] = useState<CredentialChoice>(saved?.authenticated ? 'keep' : 'none');
  const [pasted,setPasted]=useState<ParsedProxy|null>(null);
  const [pasteState,setPasteState]=useState<'ready'|'pending'|'invalid'>('ready');
  const api=window.desktop.profiles;
  const [batch,setBatch]=useState<ParsedProxy[]>([]);
  function selectProxy(item:ParsedProxy){
    setPasted(item);setHost(item.host);setPort(String(item.port));setScheme(item.scheme??'');setChoice('none');
    setResult(null);setNote('');
  }
  useEffect(()=>api.onProxyPaste(result=>{
    setResult(null);setNote('');
    setPasted(null);
    if(typeof result==='string'){setBatch([]);setPasteState(result);return;}
    setBatch(result);setPasteState('ready');
    if(result.length===1)selectProxy(result[0]);
    else {setScheme('');setHost('');setPort('');setChoice('none');}
  }),[api]);
  const [reserve,setReserve]=useState<DraftRoute>();
  const [startup,setStartup]=useState<StartupRoute>('manual');
  const held=useRef(new Set<string>());
  const reserveTicket=typeof reserve?.auth==='object'?reserve.auth.ticket:null;
  const ticket=pasted?.ticket;
  useEffect(()=>{
    const next=new Set([ticket,reserveTicket,...batch.map(p=>p.ticket)].filter((s):s is string=>!!s));
    for(const old of held.current)if(!next.has(old))void api.discardProxyPaste(old);
    held.current=next;
  },[ticket,reserveTicket,batch,api]);
  useEffect(()=>()=>{for(const old of held.current)void api.discardProxyPaste(old);},[api]);
  useEffect(()=>{routeChanged?.(!!scheme || !!pasted);},[scheme,pasted,routeChanged]);
  function clearPaste(){setPasted(null);setBatch([]);setPasteState('ready');setResult(null);}
  const [operation, setOperation] = useState<'save'|'test'>();
  const working = operation !== undefined;
  const [note, setNote] = useState('');
  const [result, setResult] = useState<ProxyResult | null>(null);
  const [hasApiToken,setHasApiToken]=useState(false);
  const [rotation,setRotation]=useState(''),[savedRotation,setSavedRotation]=useState('');
  useEffect(()=>{
    let active=true;setHasApiToken(false);
    if(savedRotation && !draft && !profile.open)window.desktop.profiles.rotationAuthorization(profile.id,'status')
      .then(value=>{if(active)setHasApiToken(value);}).catch(()=>{});
    return ()=>{active=false;};
  },[profile.id,profile.open,draft,savedRotation]);
  useEffect(()=>{
    let active=true;
    if(profile.id && profile.engine==='privacy160') window.desktop.profiles.rotationOrigin(profile.id).then(value=>{
      if(active){setSavedRotation(value??'');setRotation(value??'');}
    }).catch(()=>{if(active)setNote('Falha ao ler o serviço de renovação.');});
    return ()=>{active=false;};
  },[profile.id,profile.engine,saved?.host,saved?.scheme,saved?.port,saved?.authenticated]);
  const [standby,setStandby]=useState<ProxyView|null>(null);
  useEffect(()=>{
    let active=true;
    if(profile.id && profile.engine==='privacy160') window.desktop.profiles.standby(profile.id)
      .then(value=>{if(active)setStandby(value);}).catch(()=>{if(active)setNote('Falha ao ler a reserva.');});
    return ()=>{active=false;};
  },[profile.id,profile.engine]);
  const [library,setLibrary]=useState<ProxyEndpoint[]>([]);
  useEffect(()=>{
    let mounted=true;
    window.desktop.profiles.proxyLibrary().then(rows=>{if(mounted)setLibrary(rows);})
      .catch(()=>{if(mounted)setNote('Falha ao ler a biblioteca de proxies.');});
    return ()=>{mounted=false;};
  },[]);
  const same = saved?.scheme === scheme && saved?.host === host.trim() && saved?.port === Number(port);
  const keep = same && saved?.authenticated;
  const supportsAuth=scheme!=='socks5'||profile.engine==='privacy160';
  const auth = !supportsAuth || !scheme || (choice === 'keep' && !keep) ? 'none' : choice;
  const dirty = !!batch.length || !!pasted || pasteState!=='ready' || (scheme ? !same : !!saved) || (saved?.authenticated ? auth !== 'keep' : auth !== 'none');

  const hasDraft=dirty || observer.trim()!==(profile.ipObserver??'') || rotation!==savedRotation;
  useEffect(()=>{draftChanged(hasDraft);},[draftChanged,hasDraft]);

  async function run(kind:'save'|'test', action: () => Promise<void>) {
    setOperation(kind); workingChanged(true); setNote(''); setResult(null);
    try { await action(); }
    catch (e) { setNote(e instanceof Error ? e.message.replace(/^.*?Error: /, '') : 'Falha na operação de proxy.'); }
    finally { setOperation(undefined); workingChanged(false); }
  }
  function read():ProxyDraft {
    if(pasteState!=='ready')throw Error('Confira o proxy colado antes de salvar.');
    if(batch.length && !pasted)throw Error('Escolha um proxy da lista.');
    if(pasted && !scheme)throw Error('Escolha o protocolo do proxy.');
    if(ticket && !supportsAuth)throw Error('Este motor não aceita autenticação SOCKS5.');
    return {endpoint:scheme?{scheme,host:host.trim(),port:Number(port)}:null,auth:ticket?{ticket}:auth,
      observer:profile.engine==='privacy160'?observer.trim()||null:null,
      rotation:profile.engine==='privacy160' && scheme?rotation.trim()||null:null,
      standby:profile.engine==='privacy160'?reserve:undefined,startupRoute:profile.engine==='privacy160' && reserve?startup:undefined};
  }
  useImperativeHandle(draft,()=>({read}));
  function save(e: FormEvent) {
    e.preventDefault();
    if(draft)return;
    void run('save', async () => {
      const value=read();
      const applied=await api.setProxy(profile.id,value.endpoint,value.auth);
      setNote(applied ? 'Configuração salva.' : 'Entrada de credenciais cancelada.');
      if (applied) {
        setChoice(ticket || auth === 'prompt' ? 'keep' : auth);
        clearPaste();
        if(profile.engine==='privacy160'){
          const origin=await window.desktop.profiles.rotationOrigin(profile.id)??'';
          setSavedRotation(origin);setRotation(origin);
        }
      }
    });
  }
  return <form onSubmit={save}><Card title="Conexão do perfil">
      {profile.engine === 'privacy160' && <small>As credenciais ficam protegidas pelo Windows.</small>}
      <fieldset disabled={working || profile.open}>
        <label>Colar proxy completo<input type="password" data-proxy-paste value="" autoComplete="off" spellCheck={false}
          onChange={()=>{}} placeholder="Cole com Ctrl+V"/></label>
        {!pasted && saved && pasteState==='ready' && <small>{saved.scheme.toUpperCase()} · {saved.host}:{saved.port} · {saved.authenticated?'Com credenciais salvas':'Sem credenciais'}</small>}
        {pasteState==='invalid' && <p role="alert">Formato inválido. Confira o endereço e a porta.</p>}
        {batch.length>1 && <label>Proxy da lista<select value={pasted?batch.indexOf(pasted):''} onChange={e=>selectProxy(batch[Number(e.target.value)])}>
          <option value="" disabled>Escolha um dos {batch.length} proxies</option>
          {batch.map((p,i)=><option key={i} value={i}>{i+1} · {p.host}:{p.port}{p.username?' · '+p.username:''}</option>)}
        </select></label>}
        {batch.length>1 && <button className="secondary" type="button" onClick={()=>run('save',async()=>{
          const entries=batch.map(item=>{
            const protocol=item.scheme||scheme;
            if(!protocol)throw Error('Escolha o protocolo dos endereços sem esquema antes de importar.');
            return {scheme:protocol,host:item.host,port:item.port};
          });
          setLibrary(await api.importEndpoints(entries));
          setNote('Endereços importados na biblioteca. Cada perfil guarda suas próprias credenciais.');
        })}>Importar endereços na biblioteca</button>}
        {pasted && <p role="status">{scheme?scheme.toUpperCase():'Escolha o protocolo'} · {host}:{port} · {ticket?'Com credenciais':'Sem credenciais'}</p>}
        {pasted?.username && <small>Usuário: {pasted.username} · Senha: ••••••••</small>}
        {(pasteState==='invalid'||batch.length>0) && <button type="button" className="secondary" onClick={()=>{
          clearPaste();setScheme(saved?.scheme??'');setHost(saved?.host??'');setPort(String(saved?.port??''));
          setChoice(saved?.authenticated?'keep':'none');
        }}>Descartar colagem</button>}
        <Choices label="Protocolo" value={pasted && !scheme?'unselected':scheme} options={[{value:'',label:'Sem proxy',disabled:!!pasted},...(['http','https','socks5'] as const).map(protocol=>({value:protocol,label:protocol.toUpperCase(),disabled:!!pasted?.scheme && pasted.scheme!==protocol}))]}
          onChange={v=>{if(pasted?.scheme && v!==pasted.scheme)clearPaste();setScheme(v as ProxyScheme|'');setResult(null);}}/>
      <label>Biblioteca de proxies<select aria-label="Biblioteca de proxies" value="" onChange={e=>{
          if (!e.target.value) return;
          clearPaste();const selected=library[Number(e.target.value)];
          setScheme(selected.scheme);setHost(selected.host);setPort(String(selected.port));setResult(null);
          setChoice(saved?.authenticated && saved.scheme===selected.scheme && saved.host===selected.host && saved.port===selected.port ? 'keep' : 'none');
        }}>
          <option value="">{library.length?'Escolher endereço salvo':'Nenhum endereço salvo'}</option>{library.map((p,i)=>
            <option key={p.scheme+'://'+p.host+':'+p.port} value={i}>{p.scheme}://{p.host}:{p.port}</option>)}
        </select></label>
      <More label="Configurações avançadas">
      {scheme && <><div className="field-pair address-pair"><label>Host<input required autoComplete="off" placeholder="proxy.exemplo.com" value={host}
        onChange={e => { clearPaste();setHost(e.target.value); setResult(null); }}/></label>
        <label>Porta<input type="number" min={1} max={65535} required value={port}
          onChange={e => { clearPaste();setPort(e.target.value); setResult(null); }}/></label></div>
        {ticket ? <small>Credenciais incluídas na colagem.</small> : supportsAuth ? <label>Autenticação<select value={auth}
          onChange={e => { setChoice(e.target.value as CredentialChoice); setResult(null); }}>
          <option value="none">Sem credenciais</option>{keep && <option value="keep">Manter credenciais salvas</option>}
          <option value="prompt">Informar usuário e senha ao salvar</option></select></label> :
          <small>O Chromium aceita SOCKS5 sem autenticação.</small>}</>}
      {scheme && host && port && <button type="button" className="secondary" onClick={()=>run('save',async()=>{
        const endpoint={scheme,host:host.trim(),port:Number(port)};
        const known=library.some(p=>p.scheme===scheme && p.host===host.trim().toLowerCase() && p.port===endpoint.port);
        setLibrary(await window.desktop.profiles.changeProxyLibrary(endpoint,known?'forget':'remember'));
        setNote(known?'Endereço removido da biblioteca.':'Endereço salvo na biblioteca. As credenciais são individuais.');
      })}>{library.some(p=>p.scheme===scheme && p.host===host.trim().toLowerCase() && p.port===Number(port))?'Remover endereço da biblioteca':'Guardar endereço na biblioteca'}</button>}
      </More></fieldset>
      </Card>
      {profile.engine==='privacy160' && <More label="Reserva, observador e renovação">
      {!draft && profile.launchMode==='normal' && profile.open && standby && <button type="button" disabled={working} className="secondary" onClick={()=>run('test',async()=>{
        if(await api.reconnectStandby(profile.id)){setStandby(await api.standby(profile.id));setNote('Perfil reaberto pela reserva.');}
      })}>Reconectar pela reserva…</button>}
      {!draft && (!saved||dirty) && <small>Salve a rota ativa para usar a reserva e a renovação.</small>}
      <fieldset disabled={working || profile.open || (!draft && dirty)}><legend>Proxy de reserva</legend>
        {draft && reserve && <p>{reserve.endpoint.scheme.toUpperCase()} · {reserve.endpoint.host}:{reserve.endpoint.port}</p>}
        {standby && <p>{standby.scheme}://{standby.host}:{standby.port} · {standby.authenticated?'Com credenciais salvas':'Sem credenciais'}</p>}
        <button type="button" className="secondary" disabled={draft?!scheme:!saved} onClick={()=>run('save',async()=>{
          if(draft){
            const current=read();
            if(!current.endpoint)throw Error('Configure a rota para guardar como reserva.');
            setReserve({endpoint:current.endpoint,auth:current.auth});setNote('Rota guardada no rascunho.');return;
          }
          setStandby(await window.desktop.profiles.updateStandby(profile.id,'remember'));setNote('Rota ativa guardada como reserva.');
        })}>{(standby||reserve)?'Substituir reserva pela rota ativa':'Guardar rota ativa como reserva'}</button>
        {standby && <><button type="button" className="secondary" onClick={()=>run('test',async()=>{
          const probe=await window.desktop.profiles.testProxy(profile.id,'standby');
          setNote('Reserva · IP observado '+probe.ip+' · '+probe.latencyMs+' ms');
        })}>Testar reserva</button><button type="button" disabled={!saved || (standby.host===saved.host && standby.scheme===saved.scheme && standby.port===saved.port)}
          onClick={()=>run('save',async()=>{
            const next=await window.desktop.profiles.updateStandby(profile.id,'switch');
            setScheme(standby.scheme);setHost(standby.host);setPort(String(standby.port));
            setChoice(standby.authenticated?'keep':'none');setStandby(next);setNote('Rotas alternadas.');
          })}>Alternar rota ativa e reserva</button>
          <button type="button" className="secondary" onClick={()=>run('save',async()=>{
            setStandby(await window.desktop.profiles.updateStandby(profile.id,'forget'));setNote('Reserva removida.');
          })}>Esquecer reserva</button></>}
        {draft && reserve && <button className="secondary" type="button" onClick={()=>{setReserve(undefined);setStartup('manual');}}>Esquecer reserva</button>}
        {((saved && standby) || (draft && reserve)) && <label>Rota ao abrir o perfil<select value={draft?startup:profile.startupRoute ?? 'manual'} onChange={e=>{
          const mode=e.target.value as import('../shared/proxy').StartupRoute;
          if(draft){setStartup(mode);return;}
          void run('save',()=>window.desktop.profiles.setStartupRoute(profile.id,mode));
        }}><option value="manual">Usar a rota ativa</option><option value="failover">Testar a ativa e usar a reserva se indisponível</option>
          <option value="alternate">Alternar a cada abertura</option><option value="hourly">Alternar na próxima abertura após 1 hora, com reserva por falha</option></select></label>}
        <small>Os modos automáticos consultam o observador HTTPS de IP antes de abrir. Se houver falha de conexão, testam a outra rota uma vez. Cada endereço conserva a sua credencial. A rota permanece fixa durante a sessão.</small>
      </fieldset>
      <fieldset disabled={working || profile.open}>
        <label>Provedor de informação de IP<input type="url" value={observer} onChange={e=>{setObserver(e.target.value);setResult(null);}} placeholder="Padrão da central"/></label>
        <small>Informe um observador HTTPS que retorne JSON com o campo ip. Testar Proxy e a verificação automática de rota consultam esse serviço. Em branco usa o padrão da central.</small>
        {!draft && <button type="button" disabled={observer.trim()===(profile.ipObserver??'')} onClick={()=>run('save',async()=>{
          await window.desktop.profiles.setIpObserver(profile.id,observer.trim()||null);
          setObserver(observer.trim()?new URL(observer.trim()).href:'');setNote('Observador salvo.');
        })}>Salvar observador</button>}
      </fieldset>
      {(saved || (draft && scheme)) && profile.engine==='privacy160' && <fieldset disabled={working || (!draft && dirty) || profile.open}>
        <legend>Renovação pelo provedor</legend>
        <label>Endpoint HTTPS do serviço de renovação<input type="url" value={rotation} onChange={e=>setRotation(e.target.value)}/></label>
        <small>Para provedores que autorizam por IP ou token Bearer. Cole um caminho público sem segredos. Sem caminho, a central envia POST a /rotate. O botão consulta o IP antes e depois e envia um pedido.</small>
        {!draft && <><button type="button" disabled={rotation.trim()===savedRotation} onClick={()=>run('save',async()=>{
          await window.desktop.profiles.setRotationOrigin(profile.id,rotation.trim()||null);
          const origin=await window.desktop.profiles.rotationOrigin(profile.id)??'';
          setRotation(origin);setSavedRotation(origin);setNote('Serviço de renovação salvo.');
        })}>Salvar serviço de renovação</button>
        {savedRotation && rotation.trim()===savedRotation && <>
          <button type="button" onClick={()=>run('save',async()=>setHasApiToken(await window.desktop.profiles.rotationAuthorization(profile.id,'enter')))}>{hasApiToken?'Alterar token da API':'Cadastrar token da API'}</button>
          {hasApiToken && <button type="button" onClick={()=>run('save',async()=>setHasApiToken(await window.desktop.profiles.rotationAuthorization(profile.id,'clear')))}>Remover token da API</button>}
        </>}
        <button type="button" disabled={!savedRotation || rotation.trim()!==savedRotation} onClick={()=>run('test',async()=>{
          const {before,after}=await window.desktop.profiles.renewProxy(profile.id);
          setNote(after===null?'O provedor aceitou o pedido para processamento. Use Testar Proxy depois para conferir a saída.':before===after?'Pedido aceito. O IP observado permanece '+after+'.':'Pedido aceito. IP antes '+before+' · IP depois '+after+'.');
        })}>Solicitar renovação do IP</button></>}
      </fieldset>}
      </More>}
      {saved && <button type="button" className="secondary" disabled={working || dirty} onClick={()=>run('save',async()=>{
        const host=saved.host.includes(':') && !saved.host.startsWith('[')?'['+saved.host+']':saved.host;
        await navigator.clipboard.writeText(saved.scheme+'://'+host+':'+saved.port);
        setNote('Endereço copiado sem credenciais.');
      })}>Copiar endereço do proxy</button>}
      {profile.open && <small>Feche a janela do perfil para editar a conexão.</small>}
      {(scheme || saved) && <button className="secondary probe" disabled={working || !scheme || pasteState!=='ready'} type="button"
        onClick={()=>run('test',async()=>{
          const measured=draft || dirty || observer.trim()!==(profile.ipObserver??'')
            ? await api.testDraftProxy(profile.id||null,profile.engine,read())
            : await api.testProxy(profile.id);
          setResult(measured);
        })}>{operation==='test'?'Testando conexão…':'Testar Proxy'}</button>}
      {result && <p role="status">Conexão confirmada · IP observado: {result.ip} · {result.latencyMs} ms
        {result.authentication && (result.authentication==='accepted'?' · Autenticação aceita':' · Sem desafio de autenticação')}</p>}
      {note && <p role="status">{note}</p>}
      {!draft && <footer><button disabled={working} type="button" className="secondary" onClick={done}>Fechar</button>
      <button disabled={!dirty || working || profile.open}>{operation==='save' ? 'Salvando…' : 'Salvar proxy'}</button></footer>}
    </form>;
}
