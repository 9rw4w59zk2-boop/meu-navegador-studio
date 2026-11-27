import {useId, type ReactNode} from 'react';

export const tabs = ['Geral','Proxy','Privacidade e Rede','Navegador','Hardware e Fingerprint','Extensões e Cookies','Outros'] as const;
export type EditorTab = typeof tabs[number];
export const tabNames:Record<EditorTab,string> = {'Geral':'Detalhes','Proxy':'Proxy','Privacidade e Rede':'Privacidade e Rede','Navegador':'Navegador e navegação','Hardware e Fingerprint':'Hardware e Fingerprint','Extensões e Cookies':'Extensões e Cookies','Outros':'Outros'};
export const tabDescriptions:Record<EditorTab,string> = {
  Geral:'Escolha o motor e organize o perfil no catálogo.',
  Proxy:'Defina a rota de conexão deste perfil.',
  'Privacidade e Rede':'Controle permissões, localização e conexões.',
  Navegador:'Ajuste a experiência de navegação e exibição.',
  'Hardware e Fingerprint':'Configure as leituras de imagem, áudio e hardware.',
  'Extensões e Cookies':'Gerencie os recursos e os dados desta sessão.',
  Outros:'Ajuste a inicialização e as preferências do perfil.'
};
const icons = [
  'm12 3 9 5-9 5-9-5 9-5zm-9 9 9 5 9-5m-18 4 9 5 9-5',
  'M4 3h16a1 1 0 011 1v5a1 1 0 01-1 1H4a1 1 0 01-1-1V4a1 1 0 011-1zm0 11h16a1 1 0 011 1v5a1 1 0 01-1 1H4a1 1 0 01-1-1v-5a1 1 0 011-1zM6 7h1m3 0h3M6 18h1m3 0h3',
  'M12 2l8.5 3v6c0 5-4.5 8.7-8.5 11-4-2.3-8.5-6-8.5-11V5z M8.5 11.5l2.5 2.5 4.8-5',
  'M3 4h18a1 1 0 011 1v12a1 1 0 01-1 1H3a1 1 0 01-1-1V5a1 1 0 011-1zm6 17h6m-3-3v3',
  'M6 5h12a1 1 0 011 1v12a1 1 0 01-1 1H6a1 1 0 01-1-1V6a1 1 0 011-1zm2-3v3m4-3v3m4-3v3m-8 14v3m4-3v3m4-3v3M2 8h3m-3 4h3m-3 4h3m14-8h3m-3 4h3m-3 4h3',
  'M3 5h5a3 3 0 116 0h4v5a3 3 0 110 6v5h-5a3 3 0 10-6 0H3v-6a3 3 0 100-6V5z',
  'm12 3 9 5-9 5-9-5 9-5zm-9 9 9 5 9-5m-18 4 9 5 9-5'
];
const actionPaths = {
  group:'M3 7V5a1 1 0 011-1h5l3 3h8a1 1 0 011 1v11a1 1 0 01-1 1H4a1 1 0 01-1-1V7zm1 2h16',
  settings:'m9 3 1-1h4l1 3 3 1 2-.5 2 3-2 2v3l1.5 2-2 3-3-.6-2.5 1.5-1 2.6h-4l-1-2.6-2.5-1.5L3 19l-2-3 2-2v-3L1.5 9l2-3 3 .5L9 5z M15 12a3 3 0 11-6 0 3 3 0 016 0z',
  sort:'m4 6 3-3 3 3M7 3v17m6-4 3 3 4-4m-4 4V3',
  filter:'M3 5h18l-7 8v6l-4 2v-8z',
  lab:'M9 3h6m-5 0v6L4 19a1 1 0 001 2h14a1 1 0 001-2L14 9V3m-7 12h10',
  inspect:'M3 12s3-6 9-6 9 6 9 6-3 6-9 6-9-6-9-6zm12 0a3 3 0 11-6 0 3 3 0 016 0z',
  edit:'m4 16 11-11 4 4L8 20l-5 1zm9-9 4 4',
  copy:'M8 8h12v13H8z M5 16H3V3h12v2',
  remove:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15m-8 3v8m4-8v8'
};
export function ActionIcon({name}:{name:keyof typeof actionPaths}){
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={actionPaths[name]}/></svg>;
}
export function TabIcon({tab}:{tab:EditorTab}){
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round"><path d={icons[tabs.indexOf(tab)]}/></svg>;
}
export function Choices({label,value,options,onChange}:{label:string;value:string;options:readonly {value:string;label:string;disabled?:boolean}[];onChange(value:string):void}){
  const name=useId();
  return <fieldset className="choice-row"><legend>{label}</legend><div className="segments">
    {options.map(o=><label key={o.value} className="segment"><input type="radio" name={name} value={o.value} checked={value===o.value} disabled={o.disabled} onChange={()=>onChange(o.value)}/><span>{o.label}</span></label>)}
  </div></fieldset>;
}
export function Card({title,children}:{title:string;children:ReactNode}){
  return <section className="setting-card"><h3>{title}</h3>{children}</section>;
}
export function More({label='Detalhes técnicos',children}:{label?:string;children:ReactNode}){
  return <details className="setting-details"><summary>{label}</summary><div>{children}</div></details>;
}
