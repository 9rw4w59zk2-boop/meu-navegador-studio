import {Choices} from './editor-controls';
import {useEffect,useState,useImperativeHandle,type Ref} from 'react';
import {mediaKinds,nativeMedia,type MediaPolicy} from '../shared/media';
import type {ProfileView} from '../shared/profiles';

export function MediaEditor({profile,done,workingChanged,draft}:{draft?:Ref<{read():MediaPolicy;apply(value:MediaPolicy):void}>;profile:ProfileView;done(saved?:boolean):void;workingChanged(value:boolean):void}) {
  const [policy,setPolicy]=useState<MediaPolicy|undefined>(profile.id?undefined:nativeMedia);
  const [working,setWorking]=useState(false),[message,setMessage]=useState('');
  const api=window.desktop.profiles;
  useEffect(()=>{
    if(!profile.id)return;
    let current=true;
    api.getMedia(profile.id).then(v=>{if(current)setPolicy(v);},()=>{if(current)setMessage('Falha ao ler permissões.');});
    return ()=>{current=false;};
  },[api,profile.id]);
  useImperativeHandle(draft,()=>({read:()=>policy??nativeMedia,apply:setPolicy}));
  async function action(reset:boolean) {
    if(!policy)return;
    setWorking(true);workingChanged(true);setMessage('');
    try{
      if(reset){if(await api.resetMedia(profile.id))setMessage('Decisões de câmera e microfone restauradas.');}
      else {await api.setMedia(profile.id,policy);done(true);}
    }catch(e){setMessage(e instanceof Error?e.message:'Falha ao alterar permissões.');}
    finally{setWorking(false);workingChanged(false);}
  }
  return <form onSubmit={e=>{e.preventDefault();void action(false);}}>
    <p>Perguntar usa a decisão salva para cada site. Bloquear impede a captura mesmo após uma autorização.</p>
    {profile.open && <p>Feche o perfil para editar.</p>}
    <fieldset disabled={!policy||profile.open||working}>{mediaKinds.map(k=><Choices key={k} label={k==='camera'?'Câmera':'Microfone'} value={policy?.[k]??'ask'}
      options={[{value:'ask',label:'Perguntar'},{value:'block',label:'Bloquear'}]}
      onChange={v=>policy && setPolicy({...policy,[k]:v as 'ask'|'block'})}/>)}
      {!draft && <button type="button" onClick={()=>void action(true)}>Restaurar decisões dos sites</button>}
    </fieldset>
    <p role="status">{message}</p>{!draft && <div className="actions"><button type="submit" disabled={!policy||profile.open||working}>Salvar permissões</button>
    <button type="button" disabled={working} onClick={()=>done()}>Fechar</button></div>}</form>;
}
