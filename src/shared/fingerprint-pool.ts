import {cpuLimits, memoryLimits, hardwareLimits,validateIdentity,type IdentitySettings,type WebGLLabels} from './identity';
import {validateDisplay} from './display';

type Fields = Record<string, unknown>;
type Limits = Record<string, number | number[]>;
export type CatalogChoice = {mode:'auto';source?:'expanded'} | {mode:'manual';id:string;source?:'expanded'};
export interface CatalogEntry {
  id:string; ua:string; platform:string; os:string; arch:string; cpu:number; ram:number;
  cpuMode:unknown; memoryMode:unknown;
  width:number; height:number; ratio:number|null; vendor:string; renderer:string; gl:Limits;
  gpu:{info:Fields;limits:Limits;format:string};
}
export type CatalogGraphics = WebGLLabels;
export type EngineReading = {
  version:string; ua:string; httpUA:string; platform:string; chPlatform:string; architecture:string;
  fullVersion:string; httpFullVersion:string; httpPlatform:string;
  gl1Vendor:string|null;gl1Renderer:string|null;
  glVendor:string|null; glRenderer:string|null; gl:Fields;
  gpu:{info:Fields;limits:Fields;format:string}|null;
  cpu:number;ram:number;width:number;height:number;ratio:number;workWidth:number;workHeight:number;
};
export interface PoolHardware {cpu:number;ram:number;width:number;height:number}
export interface DisclosurePair {cpu:number; memory:number}
export interface ManualFieldPlan {
  requested:DisclosurePair;
  limits?:DisclosurePair;
  issues:string[];
}
export interface PoolResult {
  /** Present only for an opt-in expanded catalog (historical, not measured). */
  catalogDigest?:string;manualOnly?:true;
  native:PoolHardware;
  version:string; total:number; distinct:number; distinctWindows:number; originalMatches:number;
  eligible:{id:string;label:string;configuration:string;windowSize:string;hardware?:PoolHardware;graphics?:CatalogGraphics;manual:ManualFieldPlan}[];
  supportsIndividualHardware:boolean;
  manualRecords:number;manualPairs:number;manualIssues:Record<string,number>;
  counts:Record<string,number>; changes:Record<string,number>;
  historicalMajorCounts:Record<string,number>;
  graphics:{texture:unknown;storage:unknown;interStageComponents:boolean;webglRenderer:string|null};
  measured?:EngineReading;
  records?:{id:string;windowSize?:string;reasons:string[];originalDifferences:string[]}[];
}
function record(value:unknown):Fields{
  if(!value || typeof value!=='object' || Array.isArray(value)) throw Error('estrutura');
  return value as Fields;
}
function unpack(value:unknown){
  for(let i=0;i<3 && typeof value==='string';i++)value=JSON.parse(value);
  return record(value);
}
function label(v:unknown):string{if(typeof v!=='string'||!v.trim())throw Error('campo');return v;}
function integer(v:unknown){if(typeof v!=='number'||!Number.isSafeInteger(v)||v<=0)throw Error('número');return v;}
function limits(value:unknown):Limits{
  const entries=Object.entries(unpack(value));
  if(!entries.length || entries.some(([key,v])=>!/^\w+$/.test(key) || !(
    typeof v==='number'?Number.isFinite(v):Array.isArray(v)&&v.length>0&&v.every(Number.isFinite))))throw Error('limites');
  return Object.fromEntries(entries) as Limits;
}
export function decodeEntry(value:unknown,id:string):CatalogEntry {
  const r=record(value),screen=record(r.screen),gl=record(r.webgl_info),gpu=unpack(unpack(r.webgpu).value);
  const info=record(gpu.info);
  const ratio=screen.pixelRatio;
  if(ratio!==null && (typeof ratio!=='number'||!Number.isFinite(ratio)||ratio<=0))throw Error('Escala de tela inválida.');
  for(const k of ['vendor','architecture','device','description'])if(typeof info[k]!=='string')throw Error('WebGPU incompleto');
  return {id,ua:label(r.useragent),os:label(r.os),platform:label(r.platform),arch:label(r.cpuArchitecture),
    cpuMode:r.cpuMode,memoryMode:r.memoryMode,cpu:integer(r.cpu),ram:integer(r.memory),width:integer(screen.width),height:integer(screen.height),
    ratio,vendor:label(gl.unmaskedVendor),
    renderer:label(gl.unmaskedRenderer),gl:limits(gl.webgl2Maximum),
    gpu:{info,limits:limits(gpu.limits),format:label(gpu.getPreferredCanvasFormat)}};
}
const reducedUA=/^Mozilla\/5\.0 \(Windows NT 10\.0; Win64; x64\) AppleWebKit\/537\.36 \(KHTML, like Gecko\) Chrome\/(\d+)\.0\.0\.0 Safari\/537\.36$/;
function compareLimits(expected:Limits,actual:Fields,prefix:string,reasons:Set<string>){
  for(const [key,value] of Object.entries(expected)){
    if(!Object.hasOwn(actual,key)||actual[key]==null)reasons.add(prefix+' · limite indisponível: '+key);
    else if(JSON.stringify(actual[key])!==JSON.stringify(value)){
      reasons.add(prefix+' · limites divergentes');
      if(prefix==='WebGPU' && typeof value==='number' && typeof actual[key]==='number' &&
         ((key.startsWith('max')&&actual[key]<value)||(key.startsWith('min')&&actual[key]>value)))reasons.add('WebGPU · capacidade inferior: '+key);
    }
  }
}
export function assessEntry(e:CatalogEntry,m:EngineReading,allowNativeLimits=false){
  const reasons=new Set<string>();
  const major=m.version.split('.')[0],ua=reducedUA.exec(m.ua);
  if(m.version!=='160.0.8176.0'||!reducedUA.test(e.ua)||!ua||ua[1]!==major||m.ua!==m.httpUA)reasons.add('User-Agent');
  if(e.platform!==m.platform||e.os!=='windows'||m.chPlatform!=='Windows'||m.httpPlatform!==m.chPlatform||
     m.architecture!==e.arch||m.fullVersion!==m.version||m.httpFullVersion!==m.version)reasons.add('Client Hints / plataforma');
  if(!cpuLimits.some(n=>n===e.cpu))reasons.add('CPU fora dos controles');
  if(!memoryLimits.some(n=>n===e.ram))reasons.add('RAM fora dos controles');
  const size=e.width+'x'+e.height;
  try{validateDisplay({size:null,scale:null,screen:'layout',layout:{screen:size,viewport:size}});}catch{reasons.add('Resolução fora dos controles');}
  // A reference is eligible only for a measured configuration. Policy choices remain independent.
  if(allowNativeLimits){
    if(e.cpu>m.cpu||e.ram>m.ram)reasons.add('Hardware excede a capacidade nativa');
  }else if(e.cpu!==m.cpu || e.ram!==m.ram)reasons.add('CPU / RAM diferentes da medição');
  if((!allowNativeLimits&&(e.width!==m.width||e.height!==m.height))||e.ratio!==null&&e.ratio!==m.ratio)reasons.add('Tela diferente da medição');
  if(!m.gl1Vendor||!m.gl1Renderer)reasons.add('WebGL 1 · identificadores indisponíveis');
  else if(m.gl1Renderer!==e.renderer||m.gl1Vendor!==e.vendor)reasons.add('WebGL 1 · adaptador diferente');
  if(!m.glRenderer||!m.glVendor)reasons.add('WebGL · identificadores indisponíveis');
  else if(m.glRenderer!==e.renderer||m.glVendor!==e.vendor)reasons.add('WebGL · adaptador diferente');
  compareLimits(e.gl,m.gl,'WebGL 2',reasons);
  if(!m.gpu)reasons.add('WebGPU · adaptador indisponível');
  else{
    if(e.gpu.format!==m.gpu.format || Object.entries(e.gpu.info).some(([k,v])=>v!==m.gpu!.info[k]))reasons.add('WebGPU · adaptador ou formato diferente');
    compareLimits(e.gpu.limits,m.gpu.limits,'WebGPU',reasons);
  }
  return [...reasons];
}
/** Check the two explicit disclosure limits independently of GPU compatibility. */
export function manualFieldPlan(e:CatalogEntry,m:EngineReading,supportsLimits:boolean):ManualFieldPlan {
  const requested={cpu:e.cpu,memory:e.ram};
  const issues:string[]=[];
  if(e.cpuMode!=='manual'||e.memoryMode!=='manual')issues.push('A origem não solicita ambos os limites manuais');
  if(!supportsLimits)issues.push('O fluxo deste motor não aplica limites individuais de CPU e RAM');
  if(!cpuLimits.some(n=>n===e.cpu))issues.push('Contagem de CPU fora das opções do motor');
  if(!memoryLimits.some(n=>n===e.ram))issues.push('Memória fora das opções do motor');
  if(e.cpu>m.cpu||e.ram>m.ram)issues.push('Limite solicitado acima da medição nativa');
  return {requested,issues,...(!issues.length?{limits:requested}:{})};
}

export function assessPool(rows:unknown[],m:EngineReading,detailed=false,allowNativeLimits=false):PoolResult{
  const counts:Record<string,number>={},changes:Record<string,number>={},historicalMajorCounts:Record<string,number>={},eligible:PoolResult['eligible']=[];
  const records:NonNullable<PoolResult['records']>=[];
  let originalMatches=0,manualRecords=0;
  const manualPairs=new Set<string>(),manualIssues:Record<string,number>={};
  const seenIds=new Set<string>();
  const native={cpu:m.cpu,ram:m.ram,width:m.width,height:m.height};
  const usableDesktop=[m.ratio,...Object.values(native),m.workWidth,m.workHeight].every(v=>Number.isFinite(v)&&v>0)
    && m.workWidth>=640 && m.workHeight>=480;
  for(const [index,row] of rows.entries()){
    // External catalogs may omit historical rows. Preserve their original stable
    // studioId instead of renumbering after pruning, or saved profile references
    // could silently point to a different fingerprint.
    const sourceId=row && typeof row==='object' && !Array.isArray(row)
      ? (row as Record<string,unknown>).studioId : undefined;
    const id=typeof sourceId==='string' && /^dolphin-\\d{4,6}$/.test(sourceId)
      ? sourceId : 'dolphin-'+String(index+1).padStart(4,'0');
    let windowSize:string|undefined,originalDifferences:string[]=[];
    const reasons:string[]=[];
    try{
      if(seenIds.has(id))throw Error('ID duplicado no catálogo: '+id);
      seenIds.add(id);
      const e=decodeEntry(row,id);
      const sourceHistory=(row && typeof row==='object' && !Array.isArray(row)) ? (row as Record<string,unknown>).historical : undefined;
      const oldUserAgent=sourceHistory && typeof sourceHistory==='object' && !Array.isArray(sourceHistory) ? (sourceHistory as Record<string,unknown>).useragent : undefined;
      const originUA=typeof oldUserAgent==='string' ? oldUserAgent : e.ua;
      const sourceVersion=/\bChrome\/(\d+)(?:\.|\b)/.exec(originUA)?.[1] ?? 'desconhecida';
      historicalMajorCounts[sourceVersion]=(historicalMajorCounts[sourceVersion]??0)+1;
      originalDifferences=assessEntry(e,m,allowNativeLimits);
      if(e.ua!==m.ua)changes['User-Agent histórico substituído pelo nativo']=(changes['User-Agent histórico substituído pelo nativo']??0)+1;
      if(e.cpu!==m.cpu||e.ram!==m.ram)changes['CPU ou RAM diferentes da medição nativa']=(changes['CPU ou RAM diferentes da medição nativa']??0)+1;
      for(const reason of originalDifferences)changes[reason]=(changes[reason]??0)+1;
      if(!originalDifferences.length && e.ua===m.ua && e.cpu===m.cpu && e.ram===m.ram && e.width===m.width && e.height===m.height)originalMatches++;
      // Never substitute a different OS, architecture or an unverified UA.
      for(const key of ['User-Agent','Client Hints / plataforma'])if(originalDifferences.includes(key))reasons.push(key);
      if(!usableDesktop)reasons.push('Área de trabalho ou hardware sem medição válida');
      if(!reasons.length){
        const scale=Math.min(1,Math.min(8192,m.workWidth)/e.width,Math.min(4320,m.workHeight)/e.height);
        const width=Math.max(640,Math.floor(e.width*scale));
        const height=Math.max(480,Math.floor(e.height*scale));
        windowSize=width+'x'+height;
        validateDisplay({size:windowSize,sizeMode:'custom',screen:'monitor',scale:null});
        if(e.width!==width||e.height!==height)changes['Janela ajustada à área útil']=(changes['Janela ajustada à área útil']??0)+1;
        const manual=manualFieldPlan(e,m,allowNativeLimits);
        // Individual CPU/RAM disclosure is independent of WebGL/WebGPU match.
        // Full original match keeps the historical hardware path; otherwise only
        // validated manual limits become applied hardware for the Advanced batch.
        const hardware=allowNativeLimits && manual.limits
          ? {cpu:manual.limits.cpu,ram:manual.limits.memory,width:native.width,height:native.height}
          : (!originalDifferences.length && allowNativeLimits
            ? {cpu:e.cpu,ram:e.ram,width:e.width,height:e.height}:undefined);
        const effective=hardware??native;
        // Dedup key for auto batches with individual limits: CPU/RAM only.
        // Window geometry alone must not count as a distinct hardware identity.
        const configuration=allowNativeLimits && manual.limits
          ? JSON.stringify(['cpu-ram',manual.limits.cpu,manual.limits.memory])
          : JSON.stringify([m.ua,m.glVendor,m.glRenderer,effective.cpu,effective.ram,effective.width,effective.height]);
        // Graphics metadata remains part of the catalog receipt for inspection.
        const graphics:CatalogGraphics|undefined=allowNativeLimits
          ? {vendor:e.vendor,renderer:e.renderer,unmaskedVendor:e.vendor,unmaskedRenderer:e.renderer}
          : undefined;
        if(manual.limits){manualRecords++;manualPairs.add(e.cpu+'/'+e.ram);}
        for(const issue of manual.issues)manualIssues[issue]=(manualIssues[issue]??0)+1;
        eligible.push({id,configuration,windowSize,hardware,graphics,manual,label:id+' · '+e.cpu+' CPU · '+e.ram+' GiB · janela '+width+'×'+height});
      }
    }catch{windowSize=undefined;reasons.push('Registro inválido');}
    for(const reason of reasons)counts[reason]=(counts[reason]??0)+1;
    if(detailed)records.push({id,windowSize,reasons,originalDifferences});
  }
  const hardwareKeys=eligible.filter(e=>e.manual.limits).map(e=>e.manual.limits!.cpu+'/'+e.manual.limits!.memory);
  return {native,total:rows.length,version:m.version,eligible,
    distinct:allowNativeLimits?new Set(hardwareKeys).size:new Set(eligible.map(e=>e.configuration)).size,
    distinctWindows:new Set(eligible.map(e=>e.windowSize)).size,
    supportsIndividualHardware:allowNativeLimits,originalMatches,manualRecords,manualPairs:manualPairs.size,manualIssues,counts,changes,historicalMajorCounts,graphics:{texture:m.gl.MAX_TEXTURE_SIZE??null,
      storage:m.gpu?.limits.maxStorageBufferBindingSize??null,
      interStageComponents:!!m.gpu && Object.hasOwn(m.gpu.limits,'maxInterStageShaderComponents'),
      webglRenderer:m.glRenderer},...(detailed?{records,measured:m}:{})};
}

export function applyCatalogWindow(base:IdentitySettings,size:string):IdentitySettings{
  const manual=base.mode==='manual'?base:undefined;
  if(manual?.display?.layout || (manual?.display?.size && manual.display.size!==size)
    || manual?.launchFlags?.some(flag=>flag==='--start-maximized'||flag==='--start-fullscreen'))
    throw Error('O tamanho de janela do catálogo conflita com a preferência de abertura do perfil.');
  return validateIdentity({...base,mode:'manual',languages:manual?.languages??[],
    referenceTimeZone:manual?.referenceTimeZone??null,webRTC:manual?.webRTC??'inherit',
    display:{scale:null,screen:'monitor',...manual?.display,size,sizeMode:'custom'}});
}
export function applyPoolHardware(base:IdentitySettings,selected:PoolHardware,native:PoolHardware):IdentitySettings{
  const manual=base.mode==='manual'?base:undefined;
  const size=selected.width+'x'+selected.height,layout=manual?.display;
  // CPU/RAM-only references carry the measured monitor dimensions as context.
  // A display conflict matters only when the reference requests a resize.
  const resize=selected.width!==native.width||selected.height!==native.height;
  if(resize && layout && (layout.screen==='workArea'||layout.scale||layout.layout&&layout.layout.screen!==size))
    throw Error('A configuração de tela escolhida diverge da referência.');
  // Catalog selection owns CPU/RAM. Privacy presets (including "restricted")
  // must not block the fingerprint the user asked the batch to apply.
  const hardware={cpu:selected.cpu,memory:selected.ram};
  if(resize&&layout?.size)throw Error('A referência exige outra configuração de janela.');
  const display=layout??(resize?{screen:'layout' as const,layout:{screen:size,viewport:size},scale:null,size:null}:undefined);
  // The reference is recorded separately. Applying hardware must not grant
  // additional disclosure or discard the user's saved privacy preferences.
  return validateIdentity({
    ...base,version:1,mode:'manual',
    languages:manual?.languages??[],
    referenceTimeZone:manual?.referenceTimeZone??null,
    webRTC:manual?.webRTC??'inherit',
    hardware,
    ...(display?{display}:{}),
  });
}
export function selectEntries(result:PoolResult,choice:CatalogChoice,n:number):string[]{
  if(!Number.isSafeInteger(n)||n<0||n>100)throw Error('Quantidade de perfis inválida.');
  if(!n)return [];
  if(result.manualOnly && choice?.source!=='expanded')throw Error('Catálogo ampliado não selecionado corretamente.');
  if(choice?.mode==='manual'){
    if(n!==1 || !result.eligible.some(e=>e.id===choice.id))throw Error('Seleção manual exige um registro compatível para um perfil.');
    return [choice.id];
  }
  if(choice?.mode!=='auto')throw Error('Escolha uma referência ou a seleção automática.');
  if(result.manualOnly && n>10)
    throw Error('Catálogo ampliado: máximo 10 referências automáticas distintas por lote.');

  // With individual hardware support, auto batches pick distinct CPU/RAM pairs
  // that already passed manualFieldPlan — never invent GPU fields, never treat
  // window-only differences as separate hardware identities.
  const pool=result.supportsIndividualHardware
    ? result.eligible.filter(e=>e.manual.limits && e.hardware)
    : result.eligible;
  const ids=[...new Map(pool.map(e=>[e.configuration,e.id])).values()];
  if(ids.length<n)throw Error('Registros compatíveis insuficientes para este lote sem repetição. Solicitados: '+n+'. Configurações distintas disponíveis: '+ids.length+'.');
  for(let i=0;i<n;i++){const j=i+Math.floor(Math.random()*(ids.length-i));[ids[i],ids[j]]=[ids[j],ids[i]];}
  return ids.slice(0,n);
}
