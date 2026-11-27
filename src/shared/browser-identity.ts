export type Brand = { brand: string; version: string };
type Hint = string | boolean | string[] | Brand[];
export type HeadersRead = Record<string, string>;
export interface AgentRead {
  userAgent: string; platform: string; hints: Record<string, Hint>;
  availability: 'disponível' | 'API indisponível' | 'falha na coleta detalhada';
  policy?: Record<string, boolean>;
}
export interface EngineRead {
  profileId: string; engine: 'privacy159' | 'privacy160' | 'chrome-testing' | 'electron'; executable: string; version: string; source: string;
}
const fields = {
  brands: 'sec-ch-ua', mobile: 'sec-ch-ua-mobile', platform: 'sec-ch-ua-platform',
  architecture: 'sec-ch-ua-arch', bitness: 'sec-ch-ua-bitness', model: 'sec-ch-ua-model',
  platformVersion: 'sec-ch-ua-platform-version', fullVersionList: 'sec-ch-ua-full-version-list',
  uaFullVersion: 'sec-ch-ua-full-version', wow64: 'sec-ch-ua-wow64', formFactors: 'sec-ch-ua-form-factors'
} as const;
export const acceptAgentHints = Object.values(fields).join(', ');
export function agentHeaders(headers: Record<string, string|string[]|undefined>): HeadersRead {
  const result: HeadersRead = {};
  for (const name of ['user-agent', ...Object.values(fields)]) {
    const value = headers[name];
    if (typeof value === 'string') result[name] = value;
  }
  return result;
}

// Self-contained so the sandboxed Electron observation document can execute the same reading.
export async function readAgent(): Promise<AgentRead> {
  const nav = navigator as Navigator & { userAgentData?: {
    brands: Brand[]; mobile: boolean; platform: string;
    getHighEntropyValues(keys: string[]): Promise<Record<string, Hint>>;
  } };
  const data = nav.userAgentData;
  const read: AgentRead = {userAgent:nav.userAgent, platform:nav.platform, hints:{}, availability:'API indisponível'};
  if (typeof document !== 'undefined') {
    const policy=(document as Document & {featurePolicy?:{features():string[];allowsFeature(feature:string):boolean}}).featurePolicy;
    if (policy?.features && policy.allowsFeature)
      read.policy=Object.fromEntries(policy.features().filter(k=>k==='ch-ua'||k.startsWith('ch-ua-')).map(k=>[k,policy.allowsFeature(k)]));
  }
  if (!data) return read;
  read.hints = {brands:data.brands, mobile:data.mobile, platform:data.platform};
  try {
    Object.assign(read.hints, await data.getHighEntropyValues(['architecture','bitness','model','platformVersion',
      'fullVersionList','uaFullVersion','wow64','formFactors']));
    read.availability = 'disponível';
  } catch { read.availability = 'falha na coleta detalhada'; }
  return read;
}

// UA-CH uses RFC structured strings, booleans and lists of strings with a version parameter.
export function decodeHint(key: string, input: string): Hint | undefined {
  let rest = input.trim();
  function quoted() {
    const m = /^"((?:[\x20\x21\x23-\x5b\x5d-\x7e]|\\["\\])*)"/.exec(rest);
    if (!m) throw Error();
    rest = rest.slice(m[0].length);
    return m[1].replace(/\\(["\\])/g,'$1');
  }
  if (key === 'mobile' || key === 'wow64') return rest === '?1' ? true : rest === '?0' ? false : undefined;
  try {
    const branded = key === 'brands' || key === 'fullVersionList';
    if (!branded && key !== 'formFactors') {
      const value = quoted();
      return rest === '' ? value : undefined;
    }
    const brands: Brand[] = [], strings: string[] = [];
    while (rest) {
      const value = quoted();
      if (branded) {
        if (!rest.startsWith(';v=')) return undefined;
        rest = rest.slice(3);
        brands.push({brand:value, version:quoted()});
      } else strings.push(value);
      if (!rest) break;
      const comma = /^\s*,\s*(?=\S)/.exec(rest);
      if (!comma) return undefined;
      rest = rest.slice(comma[0].length);
    }
    return branded ? brands : strings;
  } catch { return undefined; }
}

type Verdict = 'Coerente' | 'Divergente' | 'Não medido';
type Row = {field:string; source:string; observed:unknown; reference:unknown; result:Verdict; reason:string};
const isBrands = (v: Hint | undefined): v is Brand[] => Array.isArray(v) && v.length > 0 &&
  v.every(x => x !== null && typeof x === 'object' && typeof x.brand === 'string' && typeof x.version === 'string');
function brandVersion(hints: Hint | undefined) {
  return isBrands(hints) ? hints.find(b=>b.brand==='Chromium')?.version : undefined;
}
function equivalent(key: string, js: Hint, wire: Hint): boolean | undefined {
  if (key==='brands' || key==='fullVersionList') {
    if (!isBrands(js) || !isBrands(wire)) return undefined;
    if (!brandVersion(js) || !brandVersion(wire)) return false;
    // Compare shared brands including Chromium. Additional brands and their ordering can vary.
    const byName = new Map(wire.map(b=>[b.brand,b.version]));
    const grease = /^Not[ (:\-./);=?_]A[ (:\-./);=?_]Brand$/;
    return js.every(b=>grease.test(b.brand) || !byName.has(b.brand) || byName.get(b.brand)===b.version);
  }
  if (Array.isArray(js) && Array.isArray(wire))
    return JSON.stringify([...js].sort())===JSON.stringify([...wire].sort());
  return js===wire;
}
const chromeToken = (ua?:string) => ua?.match(/\bChrome\/(\d+\.\d+\.\d+\.\d+)\b/)?.[1];
const nativeToken = (value:string, version:string) => value===version || value===version.split('.')[0]+'.0.0.0';
export function compareAgent(runtime:EngineRead, js:AgentRead|null, initial:HeadersRead|null, later:HeadersRead|null, context:'document'|'worker'='document') {
  const rows:Row[]=[];
  function row(field:string, source:string, observed:unknown, reference:unknown, matches:boolean|undefined, note:string) {
    rows.push({field,source,observed:observed??null,reference:reference??null,
      result:matches===undefined?'Não medido':matches?'Coerente':'Divergente',reason:note});
  }
  const version=runtime.version, token=chromeToken(js?.userAgent);
  row('Versão do Chromium','navigator.userAgent ↔ '+runtime.source,token,version,
    js ? !!token && nativeToken(token,version) : undefined,'O produto Chrome admite a versão completa ou principal.0.0.0.');
  for (const [phase,headers] of [['documento',initial],['após Accept-CH',later]] as const) {
    if (phase==='documento' && context==='worker') continue;
    const http=headers?.['user-agent'];
    const httpToken=chromeToken(http);
    row('Versão HTTP · '+phase,'User-Agent recebido ↔ '+runtime.source,httpToken,version,
      http ? !!httpToken && nativeToken(httpToken,version) : undefined,
      'Verificação independente da leitura JavaScript; a versão reduzida nativa é admitida.');
    const wirePlatform=headers?.['sec-ch-ua-platform'];
    const platform=wirePlatform===undefined?undefined:decodeHint('platform',wirePlatform);
    row('Windows · '+phase,'User-Agent e Sec-CH-UA-Platform recebidos no Windows',http,platform,
      http && platform!==undefined ? /\(Windows NT [0-9.]+(?:;|\))/.test(http) && platform==='Windows' : undefined,
      'Verifica o sistema do motor Windows nas duas declarações HTTP.');
    const normalize=(value:string)=>value.trim().replace(/\s+/g,' ').replace(/\bChrome\/([\d.]+)/, (product,v:string)=>
      nativeToken(v,version)?'Chrome/'+version:product);
    row('User-Agent · '+phase,'HTTP recebido ↔ navigator.userAgent',http,js?.userAgent,
      js && http ? normalize(http)===normalize(js.userAgent) : undefined,
      !headers?'Requisição sem captura no observador.':!http?'O servidor não recebeu o campo User-Agent.':!js?'Falha na leitura JavaScript.':
      'Comparação dos produtos e comentários, admitindo redução nativa da versão.');
  }
  row('Sistema no JavaScript','navigator.platform e navigator.userAgent do processo Windows',js?.platform,js?.userAgent,
    js ? /^Win(32|64)$/.test(js.platform) && /\(Windows NT [0-9.]+(?:;|\))/.test(js.userAgent) : undefined,
    'Declarações nativas do processo. O valor Win32 também é usado no Windows de 64 bits.');
  const h=js?.hints??{};
  const platformVersion=h.platformVersion;
  if(h.platform==='Windows' && platformVersion!==undefined){
    row('Versão de plataforma Windows','Sec-CH-UA-Platform-Version ↔ navigator.userAgentData',later?.['sec-ch-ua-platform-version'],platformVersion,
      later?.['sec-ch-ua-platform-version']===undefined?undefined:
        typeof platformVersion==='string' && /^\d+\.\d+\.\d+$/.test(platformVersion) &&
        decodeHint('platformVersion',later['sec-ch-ua-platform-version'])===platformVersion,
      'Versão declarada pelo contrato de plataforma Windows. O User-Agent reduzido pode conservar Windows NT 10.0.');
  }
  for (const [key,header] of Object.entries(fields)) {
    const expected=h[key], raw=later?.[header], parsed=raw===undefined?undefined:decodeHint(key,raw);
    const matches=parsed!==undefined && expected!==undefined ? equivalent(key,expected,parsed) : undefined;
    row(key,header+' recebido após Accept-CH ↔ navigator.userAgentData',raw,expected,matches,
      !later?'Falha na coleta da requisição posterior.':raw===undefined && js?.policy?.[header.slice(4)]===false?
      'Ausência esperada. A Permissions-Policy deste documento restringe o cabeçalho.':expected===undefined?
      (js?.availability==='disponível'?'Campo indisponível neste contexto.':js?.availability??'Falha na coleta JavaScript.'):
      raw===undefined?'Cabeçalho ausente após negociação. Disponibilidade e delegação dependem do contexto.':
      parsed===undefined?'Representação estruturada sem interpretação.':
      key==='brands'||key==='fullVersionList'?'Versões das marcas de produto compartilhadas, incluindo Chromium. A ordem e a marca GREASE podem variar.':
      matches===false?'O valor HTTP interpretado difere da leitura JavaScript.':'Comparação do valor estruturado com a leitura da API.');
    // A previously negotiated origin may already send detailed hints on navigation.
    if (initial?.[header]!==undefined) {
      const first=decodeHint(key,initial[header]);
      row(key+' · documento',header+' do documento ↔ navigator.userAgentData',initial[header],expected,
        first!==undefined && expected!==undefined?equivalent(key,expected,first):undefined,'Valor já presente no carregamento.');
    }
  }
  for (const [field,value,ref] of [['brands',brandVersion(h.brands),version.split('.')[0]],
    ['fullVersionList',brandVersion(h.fullVersionList),version],['uaFullVersion',h.uaFullVersion,version]] as const)
    row('Motor · '+field,'navigator.userAgentData ↔ '+runtime.source,value,ref,value===undefined?undefined:value===ref,
      'Versão do Chromium verificada na precisão deste campo.');
  row('Plataforma Windows','navigator.platform ↔ navigator.userAgentData.platform',js?.platform,h.platform,
    js && h.platform!==undefined ? /^Win(32|64)$/.test(js.platform) && h.platform==='Windows' : undefined,
    'Win32 é uma representação nativa do Windows inclusive em processos de 64 bits.');
  const missing=rows.some(r=>r.result==='Não medido'), divergent=rows.filter(r=>r.result==='Divergente').length;
  return {runtime, measuredAt:new Date().toISOString(),context,javascript:js, documentHeaders:initial, negotiatedHeaders:later, rows, divergent,
    result:divergent?'Divergente':missing?'Parcial':'Coerente',
    negotiation:'O documento pode preceder Accept-CH ou já ter negociado. A segunda captura pertence a uma nova requisição da mesma origem.'};
}
export type AgentComparison = ReturnType<typeof compareAgent>;

export function verifyNativeAgent(comparison:AgentComparison,full:boolean){
  const version=comparison.runtime.version;
  const token=full?version:version.split('.')[0]+'.0.0.0';
  const fields=['Versão do Chromium','User-Agent · documento','User-Agent · após Accept-CH','brands',
    'platform','fullVersionList','Motor · fullVersionList','Sistema no JavaScript','Plataforma Windows','Windows · documento','Windows · após Accept-CH'];
  const passed=fields.every(field=>comparison.rows.some(r=>r.field===field && r.result==='Coerente')) &&
    [comparison.documentHeaders?.['user-agent'],comparison.negotiatedHeaders?.['user-agent'],comparison.javascript?.userAgent]
      .every(value=>value?.split(' ').includes('Chrome/'+token));
  if(!passed || comparison.divergent)throw Error('Identidade nativa: a versão, a plataforma ou os cabeçalhos locais divergem do motor.');
  return {version,platform:comparison.javascript!.platform,token,fields};
}
