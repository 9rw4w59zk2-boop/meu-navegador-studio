import type { EngineRead, HeadersRead } from '../shared/browser-identity';
import type { LocalWebgl } from '../shared/identity';
import type { ResolvedGraphicsPreset } from '../shared/gpu-capabilities';
import { referenceCategories } from '../shared/reference-catalog';

/** Embed literal values safely in the existing nonce-protected local document. */
function literal(value: unknown): string {
  return JSON.stringify(value).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e').replaceAll('&', '\\u0026');
}

export type ProfileDiagnostics = {
  engine:EngineRead['engine']; executable:string; metadata:string; rtc:string; rtcRequested?:string; rtcRoute?:'direct'|'local-proxy'|'remote-proxy'; fullUserAgent:boolean; labels?:Record<string,string>;
};
export function normalInspectorPage(input: {id:string; profile?:ProfileDiagnostics; ipPosition?:{latitude:number;longitude:number;accuracy:number|null}; country:string|null; acceptLanguage:string|string[]|null; version:string; graphicsAtStartup:ResolvedGraphicsPreset; localWebgl?:LocalWebgl; nonce:string; webgpu?:'Real'|'Reduzido'|'Block'; assetPath?:string; initialAgent?:HeadersRead}): string {
  if (!/^[a-f0-9]{32}$/.test(input.nonce)) throw Error('Nonce inválido.');
  const version = /^\d{1,6}(?:\.\d{1,6}){3}$/.test(input.version) ? input.version : null;
  const profile=input.profile??{engine:'privacy160',executable:'Privacy160',metadata:'Nativa',rtc:'Herdar',fullUserAgent:false};
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Inspector</title>
<h1>Inspector · Abertura normal</h1><p>Leituras desta página e do seu pedido HTTP. As medições instrumentadas ficam no laboratório.</p>
<pre id="result"></pre>
<section><h2>Permissões desta origem</h2><button type="button" id="measure-permissions">Conferir permissões desta origem</button>
<pre id="permission-result" aria-live="polite"></pre></section>
<section><h2>Versão e plataforma</h2><button type="button" id="measure-agent">Comparar com os cabeçalhos HTTP</button>
<pre id="agent-result" aria-live="polite"></pre></section>
<section><h2>WebRTC</h2><p id="rtc-policy"></p><button id="check-rtc">Verificar disponibilidade</button><pre id="rtc-result"></pre></section>
<div id="active-rtc"></div>
<section><h2>Diagnóstico WebGL local</h2><p id="metadata-policy"></p>
<p>Modo ${input.localWebgl?.mode === 'mask' ? 'Mask · simulação com os rótulos salvos' : 'Off · leitura original'}. Cada contexto mostra a leitura nativa e o resultado do diagnóstico. Um valor nativo nulo indica informação indisponível.</p>
<button type="button" id="run-webgl">Testar WebGL 1 e 2</button><pre id="webgl-result" aria-live="polite"></pre></section>
<section><h2>WebGPU</h2><p>Política configurada · ${input.webgpu??'Real'}</p>
<button type="button" id="measure-gpu">Consultar adaptador e dispositivo</button><pre id="gpu-result" aria-live="polite"></pre></section>
<section ${profile.engine!=='privacy160'?'hidden':''}><h2>Catálogo de compatibilidade</h2><p>Transfira somente o estado das leituras, sem os valores acima. As categorias não medidas ficam indisponíveis.</p>
<button id="prepare" type="button">Preparar resumo para catálogo</button>
<div id="transfer" hidden><p>Copie o resumo e cole em Configurações → Banco de referências de compatibilidade.</p><label for="summary">Resumo JSON</label><br><textarea id="summary" rows="12" cols="64" readonly></textarea><br><button id="copy" type="button">Copiar resumo</button> <button id="hide" type="button">Fechar</button></div>
<p id="notice" role="status"></p></section>
<script nonce="${input.nonce}">
const get=id=>document.getElementById(id);
const readings={perfil:${literal(input.id)},modo:'normal',referenciaConfiguradaWebGLWebGPU:${literal(input.graphicsAtStartup)},posicaoAproximadaDaConexao:${literal(input.ipPosition??null)},paisDoObservador:${literal(input.country)},webdriver:navigator.webdriver,idioma:navigator.language,
  acceptLanguage:${literal(input.acceptLanguage)},locale:Intl.DateTimeFormat().resolvedOptions().locale,
  fuso:Intl.DateTimeFormat().resolvedOptions().timeZone,cpu:navigator.hardwareConcurrency,
  memoriaGiB:navigator.deviceMemory??null,telaCSS:[screen.width,screen.height]};
let permissionMeasurement;
get('measure-permissions').addEventListener('click',async()=>{
  permissionMeasurement?.abort();
  const measurement=new AbortController();permissionMeasurement=measurement;
  const values={granted:'Permitido',denied:'Negado',prompt:'Aguardando autorização'};
  const observed=new Map();
  const render=()=>{get('permission-result').textContent=[...observed.values()].join('\\n');};
  for(const [name,label] of [['geolocation','Localização'],['camera','Câmera'],['microphone','Microfone'],['local-network','Rede local'],['loopback-network','Loopback'],['local-network-access','Acesso à rede local (legado)']]){
    try{
      const status=await navigator.permissions.query({name});
      if(measurement.signal.aborted)return;
      const update=()=>{observed.set(name,label+' · '+values[status.state]);render();};
      status.addEventListener?.('change',update,{signal:measurement.signal});update();
    }catch{if(measurement.signal.aborted)return;observed.set(name,label+' · Leitura indisponível');render();}
  }
});
const profile=${literal(profile)};
get('metadata-policy').textContent='Política do perfil · '+profile.metadata+'. Os valores nativos abaixo são os observados pela página. Limites, extensões e desempenho gráfico podem continuar observáveis.';
get('rtc-policy').textContent='Política de abertura · '+profile.rtc;
get('check-rtc').onclick=()=>{
  try{const pc=new RTCPeerConnection({iceServers:[]});pc.close();get('rtc-result').textContent='Conexão permitida. Rota de rede ainda não medida.';}
  catch(error){get('rtc-result').textContent='Construção indisponível · '+error.name;}
};
const localWebgl=${literal(input.localWebgl ?? null)};
get('run-webgl').addEventListener('click',()=>{
  function check(api) {
    let gl;
    try {
      gl=document.createElement('canvas').getContext(api);
      if(!gl || gl.isContextLost()) return {estado:'Contexto indisponível'};
      const info=gl.getExtension('WEBGL_debug_renderer_info');
      const parameters={vendor:gl.VENDOR,renderer:gl.RENDERER,unmaskedVendor:0x9245,unmaskedRenderer:0x9246};
      function nativeParameter(parameter) {
        if(!info && (parameter===parameters.unmaskedVendor || parameter===parameters.unmaskedRenderer)) return null;
        return gl.getParameter(parameter);
      }
      // This reader belongs to this diagnostic context. It never changes gl or its prototype.
      function diagnosticParameter(parameter) {
        if(localWebgl?.mode==='mask'){
          for(const [key,code] of Object.entries(parameters)) if(code===parameter) return localWebgl[key];
        }
        return nativeParameter(parameter);
      }
      const labels=read=>Object.fromEntries(Object.entries(parameters).map(([key,code])=>[key,read(code)]));
      const result={estado:'Disponível',extensaoNativa:!!info,nativo:labels(nativeParameter),diagnostico:labels(diagnosticParameter),
        texturaMaxima:{nativo:nativeParameter(gl.MAX_TEXTURE_SIZE),diagnostico:diagnosticParameter(gl.MAX_TEXTURE_SIZE)}};
      const native=result.nativo;
      const identifiers=[native.vendor,native.renderer,native.unmaskedVendor,native.unmaskedRenderer];
      let conclusao='Valores nativos observados';
      if(profile.labels)conclusao=Object.keys(parameters).every(key=>native[key]===profile.labels[key])?'Quatro rótulos confirmados':'Divergente';
      else if(profile.metadata==='Proteção estrita')conclusao=!info && native.vendor==='' && native.renderer===''?'Redução observada':'Divergente';
      else if(profile.metadata==='Real')conclusao=info && identifiers.every(x=>typeof x==='string' && x.length)?'Identificação disponível':'Identificação indisponível';
      return gl.isContextLost()?{estado:'Contexto perdido'}:{...result,conclusao};
    } catch { return {estado:'Falha na leitura'}; }
    finally { gl?.getExtension('WEBGL_lose_context')?.loseContext(); }
  }
  get('webgl-result').textContent=JSON.stringify({modo:localWebgl?.mode??'off',webgl:check('webgl'),webgl2:check('webgl2')},null,2);
});
const measuredAt=new Date().toISOString().slice(0,10);
get('result').textContent=JSON.stringify(readings,null,2);
const numeric=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const text=v=>typeof v==='string'&&v.length>0;
const categories=Object.fromEntries(${literal(referenceCategories)}.map(key=>[key,'unavailable']));
if([readings.idioma,readings.locale,readings.fuso].some(text)||text(readings.acceptLanguage))categories.region='partial';
if(numeric(readings.cpu)||numeric(readings.memoriaGiB))categories.hardware=numeric(readings.cpu)&&numeric(readings.memoriaGiB)?'ok':'partial';
if(readings.telaCSS.some(numeric))categories.screen='partial';
const summary=JSON.stringify({schema:'meu-navegador.compatibility-catalog',version:1,entries:[{day:measuredAt,engine:'privacy160',version:${literal(version)},source:'inspector-normal',categories}]},null,2);
get('prepare').addEventListener('click',()=>{if(profile.engine!=='privacy160')return;get('summary').value=summary;get('transfer').hidden=false;get('summary').focus();get('summary').select();});
get('hide').addEventListener('click',()=>{get('transfer').hidden=true;get('summary').value='';get('notice').textContent='';});
get('copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(summary);get('notice').textContent='Resumo copiado.';}catch{get('summary').focus();get('summary').select();get('notice').textContent='Use Ctrl+C para copiar o resumo selecionado.';}});
document.title='Inspector · Abertura normal';
const visit=/^#confirmar-([a-f0-9]{32})$/.exec(location.hash);
if(visit)document.addEventListener('DOMContentLoaded',async()=>{
  try{
    const response=await fetch(location.pathname+'/verify/'+visit[1]+'/opened',{
      method:'POST',headers:{'X-Inspector-Nonce':${literal(input.nonce)}},cache:'no-store',redirect:'error'
    });
    if(response.ok)history.replaceState(history.state,'',location.pathname);
  }catch{ /* A central informa o prazo excedido se a confirmação não chegar. */ }
},{once:true});
</script>
<script type="application/json" id="agent-input" nonce="${input.nonce}">${literal({id:input.id,version,profile,initial:input.initialAgent??{}})}</script>
${input.assetPath && /^\/[a-f0-9]{48}\/agent\.js$/.test(input.assetPath)?'<script src="'+input.assetPath+'" nonce="'+input.nonce+'"></script>':''}</html>`;
}
