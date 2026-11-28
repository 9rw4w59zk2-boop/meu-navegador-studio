import {regionalIdentity} from '../../shared/advanced/profile-region';
import {proxyUri} from '../../shared/proxy';
import { identidadeDaPredefinicao, type AjustesPrivacidade } from '../../shared/advanced/privacidade'
import type {Perfil,Proxy} from '../../shared/advanced/types';
import {validateIdentity,type IdentitySettings} from '../../shared/identity';
import {installedPrivacyVersion} from '../external-engine';
import {profileId} from '../profile-store';
import {Browser} from './browser';
import {runtime,parentWindow} from './runtime';
import {store} from './store';

function owned(id:unknown) {
  const r=runtime();
  if(r.store.workspace!=='advanced') throw Error('A ação exige o catálogo independente do Avançado.');
  return r.store.get(profileId(id));
}
export async function testarConexao() {
  try {
    const r=runtime(); if(r.store.workspace!=='advanced')throw Error('Catálogo incorreto.');
    r.store.list();const version=await installedPrivacyVersion();
    return {nuvem:true,local:!!version,catalogo:true,motor:!!version,version,erro:version?undefined:'Instale o motor Chromium 160 em Configurações.'};
  } catch(e) {return {nuvem:false,local:false,catalogo:false,motor:false,erro:e instanceof Error?e.message:String(e)};}
}
export async function listarPerfis():Promise<Perfil[]> {
  const r=runtime();if(r.store.workspace!=='advanced')throw Error('Catálogo incorreto.');
  return (await readOnly(()=>r.profiles.list())).map(p=>({id:p.id,nome:p.name,etiquetas:(p.tags??'').split(',').map(s=>s.trim()).filter(Boolean),plataforma:'windows',catalogReference:p.catalogReference,
    site:store.sitesPorPerfil[p.id]??p.home,site2:store.sitesExtras[p.id],
    proxyTexto:p.proxy?`${p.proxy.scheme}://${p.proxy.host}:${p.proxy.port}`:undefined}));
}
function proxyDraft(proxy:Proxy|null|undefined) {
  if(!proxy)return {endpoint:null,auth:'none' as const,observer:null,rotation:null};
  const endpoint={scheme:proxy.tipo,host:proxy.host,port:proxy.porta};
  let auth:'none'|{ticket:string}='none';
  if(proxy.usuario || proxy.senha) {
    if(!proxy.usuario||!proxy.senha)throw Error('Informe usuário e senha completos do proxy.');
    const text=proxyUri(endpoint,{username:proxy.usuario,password:proxy.senha});
    const staged=runtime().profiles.paste.stage(text)[0];
    if(!staged.ticket)throw Error('Não foi possível proteger a credencial do proxy.');
    auth={ticket:staged.ticket};
  }
  return {endpoint,auth,observer:null,rotation:null};
}
export async function criarPerfil(nome:string,options:{sistema:string;etiqueta?:string;proxy?:Proxy|null;privacidade?:'anonimo'|'padrao'|'personalizada';ajustesPrivacidade?:AjustesPrivacidade;catalog?:import('../../shared/fingerprint-pool').CatalogChoice;region?:import('../../shared/advanced/types').OpcoesCriacaoMassa['region']}) {
  if(options.sistema!=='windows')throw Error('Os motores instalados executam Windows. Selecione Windows para criar o perfil.');
  const identity:IdentitySettings=options.privacidade==='personalizada'
    ? identidadeDaPredefinicao(options.ajustesPrivacidade!,!!options.proxy)
    : options.privacidade==='padrao'?{version:1,mode:'automatic'}:{
    version:1,mode:'manual',languages:[],referenceTimeZone:null,webRTC:options.proxy?'proxyOnly':'inherit',
    noise:['canvas','audio','webglExport'],individualNoise:['canvas','audio'],graphics:'reduced',fonts:'reduced'
  };
  const r=runtime();if(r.store.workspace!=='advanced')throw Error('Catálogo incorreto.');
  const draft=proxyDraft(options.proxy);
  try{return await r.profiles.createConfigured({name:nome,group:options.etiqueta?.trim()||'Avançado',tags:options.etiqueta??'',home:'',engine:'privacy160'},
    {identity:regionalIdentity(identity,options.region,!!options.proxy),catalog:options.catalog,media:options.privacidade==='personalizada'?options.ajustesPrivacidade?.midiaNormal:undefined,proxy:draft,sharedLock:false},parentWindow());}finally{if(typeof draft.auth==='object')r.profiles.paste.discard(draft.auth.ticket);}
}
export async function trocarProxyDoPerfil(id:string,proxy:Proxy|null) {
  owned(id);const r=runtime(),draft=proxyDraft(proxy);
  const identity=r.store.identity(id).requested;
  if(!proxy && identity.mode==='manual' && identity.ipRegion?.requireProxy)throw Error('A região do perfil exige um proxy. Selecione outra rota.');
  if(!proxy && identity.mode==='manual' && identity.webRTC==='proxyOnly')throw Error('WebRTC Somente proxy exige uma rota. Escolha outro proxy antes de continuar.');
  try{return await r.profiles.setProxy(id,draft.endpoint,draft.auth,parentWindow());}finally{if(typeof draft.auth==='object')r.profiles.paste.discard(draft.auth.ticket);}
}
export async function abrirNavegador(id:string):Promise<Browser> {
  owned(id);const r=runtime();
  await r.profiles.open(id,parentWindow(),'laboratory',{keepActive:store.config.manterAtivas!==false});
  const context=await r.profiles.automationContext(id);
  // The wrapper owns this exact opening. A delayed close from an old wrapper
  // must never close a newer opening with the same profile UUID.
  return new Browser(context,async()=>{await r.profiles.closeAutomation(id,context);},r.profiles.locationProblem(id));
}
export async function fecharNavegador(id:string) {owned(id);await runtime().profiles.close(id);}
export async function apagarPerfil(id:string) {owned(id);return runtime().profiles.removeAutomationProfile(id);}

async function readOnly<T>(operation:()=>T|Promise<T>):Promise<T>{
  const attempts=store.config.recursosExtras?.retryLeituras?3:1;
  for(let n=0;;n++){try{return await operation();}catch(error){if(n+1>=attempts||!/(?:SQLITE_BUSY|SQLITE_LOCKED|EAGAIN|EBUSY)/.test(String(error instanceof Error?error.message:error)))throw error;await new Promise(r=>setTimeout(r,100*(n+1)));}}
}
