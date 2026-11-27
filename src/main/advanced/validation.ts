import {regionalIdentity} from '../../shared/advanced/profile-region';
import { validarAjustesPrivacidade, validarPredefinicoesPrivacidade } from '../../shared/advanced/privacidade'
import type {Configuracoes,TempoAberto,OpcoesCriacaoMassa,Proxy} from '../../shared/advanced/types';
import {horasCicloValidas} from '../../shared/advanced/favoritos';
import {isIP} from 'node:net';
import {normalizeSite} from '../../shared/advanced/site-url';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
function int(v:unknown,min:number,max:number,label:string){if(typeof v!=='number'||!Number.isInteger(v)||v<min||v>max)throw Error(`${label} inválido.`);return v;}
function text(v:unknown,max:number,label:string){if(typeof v!=='string'||v.length>max)throw Error(`${label} inválido.`);return v;}
export const validSite=normalizeSite;
export function validTempo(value:unknown):TempoAberto {
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Temporizador inválido.');
  const t=value as TempoAberto;
  if(t.modo==='sem-limite')return t;
  // O modelo do arquivo de referência usa minutos fixos ou uma faixa ordenada.
  if(t.modo==='fixo'){const n=(t as any).minutos;if(typeof n!=='number'||!Number.isFinite(n)||n<1/60||n>10080)throw Error('Duração fixa inválida.');}
  else if(t.modo==='aleatorio'){const x=t as any;if(typeof x.de!=='number'||typeof x.ate!=='number'||!Number.isFinite(x.de)||!Number.isFinite(x.ate)||x.de<1/60||x.ate<x.de||x.ate>10080)throw Error('Faixa de tempo inválida.');}
  else throw Error('Modo de temporizador inválido.');
  return t;
}
export function validateProxy(v:unknown):Proxy {
  if(!v||typeof v!=='object')throw Error('Proxy inválido.');const p=v as Proxy;
  if(!['http','https','socks5'].includes(p.tipo))throw Error('Tipo de proxy inválido.');
  const host=text(p.host,253,'Host').replace(/^\[|\]$/g,'');if(!isIP(host)&&!/^[a-z\d](?:[a-z\d.-]*[a-z\d])?$/i.test(host))throw Error('Host do proxy inválido.');
  int(p.porta,1,65535,'Porta');if(p.usuario!==undefined)text(p.usuario,512,'Usuário');if(p.senha!==undefined)text(p.senha,2048,'Senha');
  if(p.id!==undefined)text(p.id,80,'Identificador');return p;
}
export function validateCreation(v:unknown):OpcoesCriacaoMassa {
  if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Opções de criação inválidas.');const o=v as OpcoesCriacaoMassa;
  int(o.quantidade,1,100,'Quantidade');if(!text(o.nomeBase,100,'Nome').trim())throw Error('Informe o nome base.');int(o.comecarDe,0,999999999,'Número inicial');
  if(o.sistema!=='windows')throw Error('Selecione Windows, o sistema executado pelos motores instalados.');
  if(!['nenhum','mesmo','lista'].includes(o.modoProxy)||!['http','https','socks5'].includes(o.tipoProxy))throw Error('Modo de proxy inválido.');
  text(o.etiqueta,120,'Etiqueta');if(o.proxyUnico!==undefined)text(o.proxyUnico,8192,'Proxy');if(o.listaProxies!==undefined)text(o.listaProxies,1024*1024,'Lista de proxies');
  if(o.catalog!==undefined){
    if(!o.catalog || !(o.catalog.mode==='auto'||o.catalog.mode==='manual'&&/^dolphin-\d{4}$/.test(o.catalog.id)))throw Error('Seleção de catálogo inválida.');
    if(o.atualizarProxyExistente)throw Error('A criação com catálogo preserva os perfis existentes.');
  }
  if(o.region!==undefined)regionalIdentity({mode:'automatic',version:1},o.region,o.modoProxy!=='nenhum');
  if(o.privacidade!==undefined&&!['anonimo','padrao','personalizada'].includes(o.privacidade))throw Error('Modo de privacidade inválido.');
  if(o.privacidade==='personalizada')validarAjustesPrivacidade(o.ajustesPrivacidade);
  else if(o.ajustesPrivacidade!==undefined)throw Error('Ajustes manuais exigem o modo personalizado.');
  const site=o.site===undefined?undefined:normalizeSite(o.site,true);
  const site2=o.site2===undefined?undefined:normalizeSite(o.site2,true);
  for(const t of [o.tempoAberto,o.tempoFechado,o.recarregar])if(t)validTempo(t);
  if(o.encerrarCiclo&&(!horasCicloValidas(o.encerrarCiclo.horas)||!['encerrar-navegadores','fechar-programa'].includes(o.encerrarCiclo.acao)))throw Error('Encerramento programado inválido.');
  return {...o,site,site2};
}
export function validateConfig(value:unknown,current:Configuracoes):Partial<Configuracoes>{
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Configuração inválida.');
  const input=value as Record<string,unknown>;for(const [key,v] of Object.entries(input)){
    if(!Object.hasOwn(current,key))throw Error(`Configuração desconhecida: ${key}`);
    const native=(current as any)[key];if(typeof native==='boolean'&&typeof v!=='boolean')throw Error(`Configuração inválida: ${key}`);
  }
  const p={...value} as Partial<Configuracoes>;
  if(p.etiquetaApagarAoSair!==undefined)text(p.etiquetaApagarAoSair,120,'Etiqueta de limpeza');
  if((p.apagarAoSair??current.apagarAoSair)&&!(p.etiquetaApagarAoSair??current.etiquetaApagarAoSair)?.trim())throw Error('Informe a etiqueta exata antes de ativar a limpeza ao sair.');
  if(p.recursosExtras){for(const[key,v]of Object.entries(p.recursosExtras)){if(!Object.hasOwn(current.recursosExtras??{},key)||typeof v!=='boolean')throw Error('Recurso extra inválido.');}}
  if(p.predefinicoesPrivacidade!==undefined)p.predefinicoesPrivacidade=validarPredefinicoesPrivacidade(p.predefinicoesPrivacidade);
  const predefinicoes=p.predefinicoesPrivacidade??current.predefinicoesPrivacidade??[];
  const padrao=p.predefinicaoPrivacidadePadrao??current.predefinicaoPrivacidadePadrao??'anonimo';
  if(typeof padrao!=='string'||!(['anonimo','padrao'].includes(padrao)||predefinicoes.some(item=>item.id===padrao)))throw Error('A predefinição padrão selecionada não existe.');
  if(p.siteInicial!==undefined)p.siteInicial=normalizeSite(p.siteInicial);
  if(p.tentativasReabrir!==undefined)int(p.tentativasReabrir,0,20,'Tentativas');
  if(p.limiteRam!==undefined)int(p.limiteRam,30,99,'Limite de memória');
  if(p.aberturasSimultaneas!==undefined)int(p.aberturasSimultaneas,1,4,'Aberturas simultâneas');
  if(p.intervaloEntreAberturasMs!==undefined)int(p.intervaloEntreAberturasMs,0,15000,'Intervalo');
  if(p.intervaloVerificacao!==undefined)int(p.intervaloVerificacao,0,300,'Verificação');
  if(p.miniaturas!==undefined&&!['rapida','normal','economica','desligadas'].includes(p.miniaturas))throw Error('Ritmo de miniaturas inválido.');
  if(p.tipoProxyPadrao!==undefined&&!['http','https','socks5'].includes(p.tipoProxyPadrao))throw Error('Tipo de proxy inválido.');
  if(p.modoDistribuicao!==undefined&&!['sequencia','sorteado','sem-repetir','sorteado-sem-repetir'].includes(p.modoDistribuicao))throw Error('Distribuição inválida.');
  if(p.cookiesPadrao!==undefined&&!['aceitar','recusar','desligado'].includes(p.cookiesPadrao))throw Error('Preferência de cookies inválida.');
  if(p.janelas){const g=p.janelas;int(g.largura,200,8192,'Largura');int(g.altura,200,8192,'Altura');int(g.colunas,1,30,'Colunas');int(g.linhas,1,30,'Linhas');int(g.espaco,0,200,'Espaçamento');if(!['blocos-3x2','linha','coluna'].includes(g.ordem)||!Array.isArray(g.monitores)||g.monitores.length>32||!g.monitores.every(x=>Number.isSafeInteger(x)))throw Error('Grade inválida.');}
  return {...p,repoAtualizacao:current.repoAtualizacao};
}
export function validateCall(name:unknown,input:unknown):{name:string;args:any[]} {
  if(typeof name!=='string'||!/^[A-Za-z][A-Za-z0-9]{1,63}$/.test(name)||['constructor','prototype','__proto__'].includes(name)||!Array.isArray(input)||input.length>12)throw Error('Ação inválida.');
  if(Buffer.byteLength(JSON.stringify(input))>128*1024*1024)throw Error('A entrada excedeu o limite de 128 MiB.');
  const a=[...input] as any[];
  if(['criarEmMassa'].includes(name))a[0]=validateCreation(a[0]);if(name==='iniciarCriacaoNoPc')a[1]=validateCreation(a[1]);
  if(['abrirPerfis','apagarPerfis','alterarSitesEmMassa'].includes(name)){if(!Array.isArray(a[0])||a[0].length>10000||a[0].some((id:unknown)=>typeof id!=='string'||!uuid.test(id)))throw Error('Selecione perfis válidos deste modo.');}
  if(name==='definirSite'){if(!uuid.test(a[0]))throw Error('Perfil inválido.');a[1]=normalizeSite(a[1],true);}
  if(['reabrirTodosEmNovoSite'].includes(name))a[0]=normalizeSite(a[0]);if(name==='alterarSitesEmMassa')a[1]=normalizeSite(a[1]);
  if(name==='salvarFavoritoPerfil'){a[1]=normalizeSite(a[1]);if(a[2]?.site2!==undefined)a[2]={...a[2],site2:normalizeSite(a[2].site2,true)};}
  if(['f5','verificarVideoAgora','testarPlayLocal','retomarDiagnostico','cancelarCiclo','reabrirCicloAgora','substituir','trazerParaFrente','abasNavegador','miniaturaGrande','escolherAba','clicarNavegador','rolarNavegador','digitarNavegador','diagnosticarProxyPerfil','alterarEsperaCiclo'].includes(name))int(a[0],1,1000000,'Janela');
  if(['encerrar','ajustarCronometros'].includes(name)&&(!Array.isArray(a[0])||a[0].length>10000||a[0].some((s:unknown)=>!Number.isSafeInteger(s)||Number(s)<1)))throw Error('Janelas inválidas.');
  if(name==='ajustarCronometros'){if(!['f5','fechamento'].includes(a[1]))throw Error('Tipo de cronômetro inválido.');validTempo(a[2]);if(a[5])validTempo(a[5]);}
  if(name==='adicionar')int(a[0],1,100,'Quantidade');
  if(name==='salvarProxies'){if(!Array.isArray(a[0])||a[0].length>10000)throw Error('Lista de proxies inválida.');a[0].forEach(validateProxy);}
  if(['adicionarProxies','testarTexto'].includes(name))text(a[0],1024*1024,'Lista');
  if(name==='clicarNavegador'||name==='rolarNavegador'){for(const n of [a[1],a[2]])if(typeof n!=='number'||!Number.isFinite(n)||n<0||n>1)throw Error('Coordenada inválida.');}
  if(name==='rolarNavegador'&&(typeof a[3]!=='number'||!Number.isFinite(a[3])||Math.abs(a[3])>20000))throw Error('Rolagem inválida.');
  if(name==='digitarNavegador'){text(a[1],100000,'Texto');if(a[2]!==undefined)text(a[2],80,'Tecla');}
  if(['iaAutoDesligar','obsPrincipal','obsTodos'].includes(name)&&typeof a[0]!=='boolean')throw Error('Estado inválido.');
  if(name==='obsCanal'){text(a[0],256,'Canal');if(typeof a[1]!=='boolean')throw Error('Estado inválido.');}
  if(['gerarPrompt','iaPromptLocal'].includes(name)){if(!a[0]||!['imagem','editar','video'].includes(a[0].tipo)||!text(a[0].texto,30000,'Pedido').trim())throw Error('Pedido de prompt inválido.');}
  return {name,args:a};
}
