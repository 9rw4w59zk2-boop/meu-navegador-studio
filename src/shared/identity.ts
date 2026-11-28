import { validateGraphicsPreset, type GraphicsPreset } from './gpu-capabilities';
import {validateProtectedPorts} from './port-protection';
import {validateRtcRelay, type RtcRelay} from './rtc-relay';
import {httpsAddress} from './address';
import { validateDisplay, type DisplaySettings } from './display';
import {readRestrictions, type ApiRestriction} from './api-restrictions';
export const labelKeys=['vendor','renderer','unmaskedVendor','unmaskedRenderer'] as const;
export type WebGLLabels=Record<typeof labelKeys[number],string>;
export type LocalWebgl = WebGLLabels & { mode:'mask'|'off' };

function validateLocalWebgl(input: unknown): LocalWebgl | undefined {
  if (input === undefined) return undefined;
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Seleção WebGL local inválida.');
  const row = input as Record<string,unknown>;
  if ((row.mode !== 'mask' && row.mode !== 'off') || Object.keys(row).length !== 5 ||
      !labelKeys.every(key => typeof row[key] === 'string' && /^[ -~]{1,120}$/.test(row[key]) && row[key].trim() === row[key]))
    throw Error('Seleção WebGL local inválida.');
  const { vendor, renderer, unmaskedVendor, unmaskedRenderer } = row as WebGLLabels;
  return {mode:row.mode, vendor, renderer, unmaskedVendor, unmaskedRenderer};
}

// Shared by every compatible profile. These strings identify no hardware.
export const genericGraphicsLabels:Readonly<WebGLLabels>=Object.freeze({
  vendor:'WebKit',renderer:'WebKit WebGL',unmaskedVendor:'Generic',unmaskedRenderer:'Generic Renderer'
});
export type RtcPreference = 'altered' | 'inherit' | 'default' | 'default_public_interface_only' | 'default_public_and_private_interfaces' | 'disable_non_proxied_udp' | 'blocked' | 'proxyOnly';
export const cpuLimits = [1,2,3,4,5,6,7,8,9,10,11,12,16] as const;
export const memoryLimits = [1,2,4,8,16,32] as const;
export interface HardwareLimits {
  cpu: number | null;
  memory: number | null;
}

export function hardwareLimits(value: 'restricted' | HardwareLimits | undefined): HardwareLimits {
  if (value === 'restricted') return { cpu: 2, memory: 2 };
  return value ?? { cpu: null, memory: null };
}

function validateHardware(value: unknown): 'restricted' | HardwareLimits | undefined {
  if (value === undefined || value === 'restricted') return value;
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 2)
    throw new Error('Configuração de hardware inválida.');
  const { cpu, memory } = value as Record<string,unknown>;
  function allowed(n: unknown, values: readonly number[]): n is number|null {
    return n === null || typeof n === 'number' && values.includes(n);
  }
  if (!allowed(cpu,cpuLimits) || !allowed(memory,memoryLimits)) throw new Error('Limite de hardware indisponível.');
  return cpu === null && memory === null ? undefined : {cpu,memory};
}
// Native readback units. The legacy presets keep their original encodings.
export const canvasSteps = [3,5,6,7,8,9,10,11,12,13,14,15,16] as const;
export const optionalFontFamilies = ['Georgia','Verdana','Trebuchet MS'] as const;
export type OptionalFontFamily = typeof optionalFontFamilies[number];
export function fontMask(families: readonly OptionalFontFamily[]) {
  return optionalFontFamilies.reduce((bits,family,i)=>families.includes(family) ? bits | (1 << i) : bits,0);
}
export const audioBits = [12,13,14,15,16,17,18,19,21] as const;
export const noiseSurfaces = ['canvas', 'audio', 'webglExport'] as const;
export type NoiseSurface = typeof noiseSurfaces[number];
export const allowedLaunchFlags=['--force-prefers-reduced-motion','--force-dark-mode','--start-maximized'] as const;
export const additionalLaunchFlags = ['--mute-audio', '--enable-smooth-scrolling',
  '--autoplay-policy=document-user-activation-required'] as const;
export type LaunchFlag = typeof additionalLaunchFlags[number] | typeof allowedLaunchFlags[number] | '--start-fullscreen' | '--disable-smooth-scrolling' | '--restore-last-session' | `--window-position=${number},${number}` | `--window-size=${number},${number}`;

export function launchArguments(value: unknown): LaunchFlag[] {
  if (!Array.isArray(value) || !value.length || value.length > 6)
    throw Error('Informe de um a seis argumentos de lançamento.');
  const names = new Set<string>();
  for (const flag of value) {
    if (typeof flag !== 'string') throw Error('Argumento de lançamento inválido.');
    const position = /^--window-position=(-?\d{1,5}),(-?\d{1,5})$/.exec(flag);
    const size = /^--window-size=([1-9]\d{2,3}),([1-9]\d{2,3})$/.exec(flag);
    const validSize = size && Number(size[1])>=320 && Number(size[2])>=240 && size.slice(1).every(v=>Number(v)<=8192);
    if (!validSize && ![...allowedLaunchFlags,...additionalLaunchFlags].some(item=>item===flag) && flag !== '--start-fullscreen' && flag !== '--disable-smooth-scrolling' && flag !== '--restore-last-session' &&
        !(position && position.slice(1).every(n=>Math.abs(Number(n)) <= 32767)))
      throw Error('Argumento de lançamento indisponível.');
    const name = flag.split('=')[0];
    if (names.has(name)) throw Error('Argumento de lançamento duplicado.');
    names.add(name);
  }
  if(names.has('--enable-smooth-scrolling') && names.has('--disable-smooth-scrolling'))
    throw Error('Argumentos de rolagem incompatíveis.');
  if(names.has('--window-size') && (names.has('--start-maximized') || names.has('--start-fullscreen')))
    throw Error('Argumentos de tamanho e estado inicial da janela incompatíveis.');
  if(names.has('--start-fullscreen') && (names.has('--start-maximized') || names.has('--window-position')))
    throw Error('Argumentos de tela cheia e geometria de janela incompatíveis.');
  if (names.has('--start-maximized') && names.has('--window-position'))
    throw Error('Escolha abertura maximizada ou posição inicial.');
  return [...value] as LaunchFlag[];
}
export type LocationPolicy = 'ask' | 'allow' | 'block';

export const fallbackFamilies = ['Arial','Courier New','Segoe UI'] as const;
export type FallbackFamily = typeof fallbackFamilies[number];
export interface IpRegionPolicy {endpoint:string; zone:boolean; location:boolean; proxyLocale?:true; requireProxy?:true; nativeZone?:true}
export type IdentitySettings =
  | { version: 1; mode: 'automatic'; localWebgl?: LocalWebgl; graphicsPreset?: GraphicsPreset }
  | { version: 1; mode: 'manual'; clientRectsNoise?: true; macAddress?: string; deviceName?: string; rtcRelay?: RtcRelay; localWebgl?: LocalWebgl; graphicsPreset?: GraphicsPreset; uiLanguage?: 'en-US'|'fr'; fallbackEncoding?: 'UTF-8'|'windows-1252'; scriptFonts?:true; requireNativeIdentity?:true; restrictRangeRects?:true; fullUserAgent?: true; pinnedVersion?:string; restrictions?: ApiRestriction[]; noise?: NoiseSurface[]; fineNoise?: NoiseSurface[]; canvasStep?: number; audioBits?: number; virtualCameras?: number; virtualAudio?: {inputs:number;outputs:number}; extraFonts?: OptionalFontFamily[]; sansFamily?: FallbackFamily; protectedPorts?:number[]; blockLocalNetwork?: true; blockThirdPartyCookies?: true; geolocation?: LocationPolicy; locationOrigins?:string[]; nativeWebglInfo?: true; maskWebgl?: true; webglLabels?: WebGLLabels; individualNoise?: ('canvas'|'audio')[]; dnt?: boolean; dns?: string; ipRegion?: IpRegionPolicy; launchFlags?: LaunchFlag[]; titleFromProfile?: true; startupPages?: string[]; fonts?: 'reduced'; graphics?: 'reduced' | 'compatible'; hardware?: 'restricted' | HardwareLimits; display?: DisplaySettings; languages: string[]; webRTC: RtcPreference; referenceTimeZone: string | null };

export interface IdentitySnapshot {
  requested: IdentitySettings;
  requestedHeader: string | null;
  observedHeader: string | null;
  observedNavigation: boolean;
  rtcPolicy: string;
  proxied: boolean;
}

export function validateIdentity(input: unknown): IdentitySettings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Identidade inválida.');
  const data = input as Record<string, unknown>;
  if (data.version !== 1) throw new Error('Versão de identidade incompatível.');
  const preset = validateGraphicsPreset(data.graphicsPreset);
  const localWebgl = validateLocalWebgl(data.localWebgl);
  const presetFields = { ...(preset ? {graphicsPreset:preset} : {}), ...(localWebgl ? {localWebgl} : {}) };
  if (data.mode === 'automatic') {
    if (Object.keys(data).some(key => !['mode','version','graphicsPreset','localWebgl'].includes(key))) throw new Error('O modo automático não aceita ajustes manuais.');
    return { version: 1, mode: 'automatic', ...presetFields };
  }
  if (data.mode !== 'manual' || Object.keys(data).some(key =>
    !['version','mode','languages','webRTC','referenceTimeZone','hardware','display','graphics','graphicsPreset','localWebgl','fonts','restrictions','noise','fineNoise','canvasStep','audioBits','virtualCameras','virtualAudio','extraFonts','sansFamily','blockThirdPartyCookies','blockLocalNetwork','protectedPorts','geolocation','locationOrigins','dnt','dns','uiLanguage','fallbackEncoding','scriptFonts','pinnedVersion','requireNativeIdentity','restrictRangeRects','clientRectsNoise','macAddress','deviceName','rtcRelay','fullUserAgent','nativeWebglInfo','maskWebgl','webglLabels','individualNoise','ipRegion','launchFlags','titleFromProfile','startupPages'].includes(key))) throw new Error('Opção de identidade desconhecida.');
  if (!Array.isArray(data.languages) || data.languages.length > 10)
    throw new Error('Informe até dez idiomas em ordem de preferência.');
  const languages = Array.from(data.languages, (tag: unknown) => {
    if (typeof tag !== 'string' || !tag.length || tag.length > 63) throw new Error('Idioma inválido.');
    try { return Intl.getCanonicalLocales(tag)[0]; } catch { throw new Error('Use identificadores de idioma como pt-BR ou en-US.'); }
  });
  if (new Set(languages).size !== languages.length) throw new Error('A lista contém idiomas repetidos.');
  const uiLanguage=data.uiLanguage;
  if(uiLanguage!==undefined && (uiLanguage!=='en-US' && uiLanguage!=='fr' ||
      (languages.length!==1 && !(languages.length===0 && (data.ipRegion as Partial<IpRegionPolicy>|null)?.proxyLocale===true))))
    throw Error('Escolha um idioma de conteúdo para separar o idioma da interface.');
  const webRTC = data.webRTC;
  const protectedPorts=validateProtectedPorts(data.protectedPorts);
  if (webRTC !== 'altered' && webRTC !== 'inherit' && webRTC !== 'default' && webRTC !== 'default_public_interface_only' && webRTC !== 'default_public_and_private_interfaces' && webRTC !== 'disable_non_proxied_udp' && webRTC !== 'blocked' && webRTC !== 'proxyOnly')
    throw new Error('Política WebRTC inválida.');
  let referenceTimeZone = null;
  if (data.referenceTimeZone !== null) {
    const zone = data.referenceTimeZone;
    if (typeof zone !== 'string' || !zone || zone.length > 80 || /^[+-]/.test(zone)) throw new Error('Fuso IANA inválido.');
    try { referenceTimeZone = new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions().timeZone; }
    catch { throw new Error('Fuso IANA inválido.'); }
  }
  const hardware = validateHardware(data.hardware);
  const display = validateDisplay(data.display);
  const graphics = data.graphics;
  if (graphics !== undefined && graphics !== 'reduced' && graphics !== 'compatible') throw new Error('Política gráfica inválida.');
  const fonts = data.fonts;
  if (fonts !== undefined && fonts !== 'reduced') throw new Error('Política de fontes inválida.');
  const extra = data.extraFonts;
  if (extra !== undefined && (!Array.isArray(extra) || fonts !== 'reduced' ||
      new Set(extra).size !== extra.length || extra.some(f=>!optionalFontFamilies.includes(f))))
    throw Error('Escolha famílias adicionais da lista de fontes reduzidas.');
  const extraFonts = optionalFontFamilies.filter(f=>Array.isArray(extra) && extra.includes(f));
  const restrictions = readRestrictions(data.restrictions);
  const noise = data.noise ?? [];
  if (data.noise === null || !Array.isArray(noise) || noise.some(k => !noiseSurfaces.includes(k)) ||
      new Set(noise).size !== noise.length)
    throw new Error('Opção de ruído inválida.');
  if ((noise.includes('canvas') && restrictions.includes('canvasReadback')) ||
      (noise.includes('audio') && restrictions.includes('offlineAudio')))
    throw new Error('Selecione apenas um modo por operação.');
  const fine = data.fineNoise ?? [];
  if (!Array.isArray(fine) || new Set(fine).size !== fine.length ||
      fine.some(surface => !noise.includes(surface))) throw Error('A precisão fina exige Noise ativo na mesma operação.');
  const precision = (field: 'canvasStep'|'audioBits', surface: NoiseSurface, choices: readonly number[]) => {
    const value = data[field];
    if (value === undefined) return;
    if (typeof value !== 'number' || !choices.includes(value) || !noise.includes(surface) || fine.includes(surface))
      throw Error('Precisão personalizada incompatível com a operação selecionada.');
    return value;
  };
  const canvasStep = precision('canvasStep','canvas',canvasSteps);
  const sampleBits = precision('audioBits','audio',audioBits);
  const virtualCameras = data.virtualCameras;
  if (virtualCameras !== undefined && (typeof virtualCameras !== 'number' ||
      !Number.isInteger(virtualCameras) || virtualCameras < 0 || virtualCameras > 10))
    throw Error('Escolha entre 0 e 10 câmeras sintéticas.');
  let virtualAudio: {inputs:number;outputs:number} | undefined;
  if (data.virtualAudio !== undefined) {
    const v=data.virtualAudio;
    if (virtualCameras === undefined || !v || typeof v!=='object' || Array.isArray(v) || Object.keys(v).length!==2)
      throw Error('A quantidade de dispositivos de áudio exige captura sintética.');
    const {inputs,outputs}=v as Record<string,unknown>;
    const count=(n:unknown):n is number=>typeof n==='number' && Number.isInteger(n) && n>=0 && n<=10;
    if (!count(inputs) || !count(outputs)) throw Error('Escolha de 0 a 10 entradas e saídas sintéticas.');
    virtualAudio={inputs,outputs};
  }
  const family=data.sansFamily;
  const sansFamily=fallbackFamilies.find(value=>value===family);
  if(family!==undefined && !sansFamily)throw Error('Família sans-serif não suportada.');
  const blockThirdPartyCookies=data.blockThirdPartyCookies;
  if(blockThirdPartyCookies!==undefined && blockThirdPartyCookies!==true)throw Error('Política de cookies inválida.');
  let locationOrigins:string[]|undefined;
  if(data.locationOrigins!==undefined){
    if(data.geolocation!=='allow'||!Array.isArray(data.locationOrigins)||!data.locationOrigins.length||data.locationOrigins.length>32)throw Error('Informe de uma a 32 origens autorizadas.');
    locationOrigins=[...new Set(data.locationOrigins.map((item:unknown)=>{
      if(typeof item!=='string'||item.length>512)throw Error('Origem inválida.');
      const url=httpsAddress(item);
      if(!url||url.pathname!=='/'||url.search||url.hash||url.hostname.includes('*'))throw Error('Use uma origem HTTPS exata, sem caminho.');
      return url.origin;
    }))];
  }
  if(data.blockLocalNetwork!==undefined && data.blockLocalNetwork!==true)throw Error('Restrição de rede local inválida.');
  const geolocation = data.geolocation;
  if (geolocation !== undefined && geolocation !== 'ask' && geolocation !== 'allow' && geolocation !== 'block')
    throw new Error('Permissão de localização inválida.');
  const fallbackEncoding=data.fallbackEncoding;
  if(fallbackEncoding!==undefined && fallbackEncoding!=='UTF-8' && fallbackEncoding!=='windows-1252')
    throw Error('Codificação de documento não suportada.');
  const pinnedVersion=data.pinnedVersion;
  if(pinnedVersion!==undefined && (typeof pinnedVersion!=='string' || !/^\d{1,3}(?:\.\d{1,7}){3}$/.test(pinnedVersion)))
    throw Error('Versão exigida do Chromium inválida.');
  const scriptFonts=data.scriptFonts;
  if(scriptFonts!==undefined && scriptFonts!==true)throw Error('Preferência de fontes por escrita inválida.');
  const requireNativeIdentity=data.requireNativeIdentity;
  if(requireNativeIdentity!==undefined && requireNativeIdentity!==true)throw Error('Verificação de motor inválida.');
  const restrictRangeRects=data.restrictRangeRects;
  if(restrictRangeRects!==undefined && restrictRangeRects!==true)throw Error('Política de geometria de texto inválida.');
  const clientRectsNoise=data.clientRectsNoise;
  if(clientRectsNoise!==undefined && clientRectsNoise!==true)throw Error('Modo Client Rects Noise inválido.');
  let macAddress: string|undefined;
  if(data.macAddress!==undefined){
    if(typeof data.macAddress!=='string' || !/^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(data.macAddress))
      throw Error('Use MAC no formato 02:00:00:00:00:01.');
    const address=data.macAddress.toUpperCase();
    const first=Number.parseInt(address.slice(0,2),16);
    if((first&1)!==0 || /^00(?::00){5}$/.test(address))throw Error('Informe um MAC unicast válido.');
    macAddress=address;
  }
  let deviceName:string|undefined;
  if(data.deviceName!==undefined){
    if(typeof data.deviceName!=='string' || !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,13}[A-Za-z0-9])?$/.test(data.deviceName) || /^\d+$/.test(data.deviceName))
      throw Error('Nome do dispositivo: use 1 a 15 caracteres, letras, números e hífen.');
    deviceName=data.deviceName.toUpperCase();
  }
  const rtcRelay=validateRtcRelay(data.rtcRelay);
  if(rtcRelay && !['altered','disable_non_proxied_udp','proxyOnly'].includes(webRTC as string))
    throw Error('WebRTC Manual TURN exige a política Alterado, UDP restrito ou Somente proxy.');
  const fullUserAgent=data.fullUserAgent;
  if(fullUserAgent!==undefined && fullUserAgent!==true)throw Error('Precisão de versão do User-Agent inválida.');
  let webglLabels:WebGLLabels|undefined;
  if(data.webglLabels!==undefined){
    const fields=data.webglLabels as Record<string,unknown>|null;
    if(!fields || typeof fields!=='object' || Object.keys(fields).length!==4 || data.maskWebgl!==true)
      throw Error('Informe os quatro rótulos no modo de metadados declarados.');
    webglLabels={} as WebGLLabels;
    for(const key of labelKeys){
      const value=fields[key];
      if(typeof value!=='string' || !value.trim() || value.length>120 || /[^ -~]/.test(value))
        throw Error('Cada rótulo gráfico aceita de 1 a 120 caracteres ASCII visíveis.');
      webglLabels[key]=value.trim();
    }
  }
  const individual=data.individualNoise;
  if(individual!==undefined && (!Array.isArray(individual) || !individual.length || individual.length>2 ||
      new Set(individual).size!==individual.length || individual.some(k=>
        (k!=='canvas' && k!=='audio') || !noise.includes(k) || fine.includes(k) ||
        (k==='canvas'?canvasStep:sampleBits)!==undefined))) throw Error('Precisão individual incompatível.');
  if(graphics==='compatible' && (data.maskWebgl!==undefined || data.webglLabels!==undefined || data.nativeWebglInfo!==undefined))
    throw Error('A identificação gráfica genérica é incompatível com rótulos personalizados ou divulgação do driver.');
  const nativeWebglInfo=data.nativeWebglInfo;
  if(nativeWebglInfo!==undefined && (nativeWebglInfo!==true || data.maskWebgl || graphics==='reduced'))
    throw Error('A divulgação nativa de WebGL exige desativar a máscara e a redução gráfica.');
  const maskWebgl=data.maskWebgl;
  if(maskWebgl!==undefined && maskWebgl!==true)throw Error('Configuração de metadados WebGL inválida.');
  let ipRegion:IpRegionPolicy|undefined;
  if(data.ipRegion!==undefined){
    const item=data.ipRegion as Partial<IpRegionPolicy>|null;
    if(!item || typeof item!=='object' || Object.keys(item).some(key=>!['endpoint','zone','location','proxyLocale','requireProxy','nativeZone'].includes(key)) ||
       (item.nativeZone!==undefined && (item.nativeZone!==true || !item.proxyLocale || item.zone)) ||
       (item.requireProxy!==undefined && (item.requireProxy!==true || !(item.zone || item.location || item.proxyLocale))) ||
       (item.proxyLocale!==undefined && item.proxyLocale!==true) || typeof item.zone!=='boolean' ||
       typeof item.location!=='boolean' || (!item.zone && !item.location && !item.proxyLocale))throw Error('Configuração regional por IP inválida.');
    const url=httpsAddress(item.endpoint);
    if(!url || url.search || url.hash)throw Error('Informe o endpoint regional HTTPS sem credenciais ou consulta.');
    if(item.zone && referenceTimeZone)throw Error('Escolha fuso fixo ou fuso por IP.');
    ipRegion={endpoint:url.href,zone:item.zone,location:item.location,...(item.nativeZone?{nativeZone:true}:{}),...(item.requireProxy?{requireProxy:true}:{}),...(item.proxyLocale?{proxyLocale:true}:{})};
  }
  let dns:string|undefined;
  if (data.dns!==undefined) {
    const url=httpsAddress(data.dns);
    if (!url || url.search || url.hash || url.pathname==='/' || /[{}]/.test(String(data.dns)))
      throw Error('Use um endpoint DNS sobre HTTPS (POST), sem consulta, fragmento ou credenciais.');
    dns=url.href;
  }
  const launchFlags=data.launchFlags===undefined ? undefined : launchArguments(data.launchFlags);
  const dnt=data.dnt, titleFromProfile=data.titleFromProfile;
  if (dnt!==undefined && typeof dnt!=='boolean') throw Error('Preferência DNT inválida.');
  if (titleFromProfile!==undefined && titleFromProfile!==true) throw Error('Nome de janela inválido.');
  let startupPages: string[] | undefined;
  if (data.startupPages!==undefined) {
    if (!Array.isArray(data.startupPages) || data.startupPages.length>20) throw Error('Informe até 20 abas adicionais.');
    const pages=data.startupPages.map(value=>{
      const url=httpsAddress(value);
      if(!url) throw Error('Informe URLs HTTPS sem credenciais para a abertura.');
      return url.href;
    });
    if (pages.length) startupPages=[...new Set(pages)];
  }
  if((display?.size || display?.layout) && launchFlags?.some(arg=>arg.startsWith('--window-size=')))
    throw Error('Escolha o tamanho da janela no editor ou nos argumentos.');
  if(display?.layout && launchFlags?.some(arg=>arg==='--start-fullscreen' || arg==='--start-maximized' || arg.startsWith('--window-position=')))
    throw Error('Posição inicial e maximização exigem a janela nativa.');
  if(launchFlags?.includes('--start-fullscreen') && display?.size)throw Error('Escolha tela cheia ou tamanho inicial.');
  if (launchFlags?.includes('--start-maximized') && display?.size) throw Error('Escolha tamanho inicial ou abertura maximizada.');
  if (!protectedPorts && !data.blockLocalNetwork && !localWebgl && !preset && !scriptFonts && !requireNativeIdentity && !restrictRangeRects && !clientRectsNoise && !macAddress && !deviceName && !rtcRelay && !pinnedVersion && virtualCameras === undefined && !uiLanguage && !fallbackEncoding && !fullUserAgent && !sansFamily && !blockThirdPartyCookies && !maskWebgl && !nativeWebglInfo && !ipRegion && !dns && !launchFlags && dnt===undefined && !titleFromProfile && !startupPages && !geolocation && !noise.length && !restrictions.length && !fonts && !graphics && !hardware && !display && !languages.length && webRTC === 'inherit' && !referenceTimeZone)
    throw new Error('Escolha uma preferência manual ou use o modo automático.');
  return { version: 1, mode: 'manual', ...presetFields, ...(protectedPorts?{protectedPorts}:{}), ...(data.blockLocalNetwork?{blockLocalNetwork:true}:{}), ...(scriptFonts?{scriptFonts:true}:{}), languages, webRTC, referenceTimeZone, ...(canvasStep?{canvasStep}:{}), ...(sampleBits?{audioBits:sampleBits}:{}), ...(virtualCameras!==undefined?{virtualCameras}:{}), ...(virtualAudio?{virtualAudio}:{}), ...(extraFonts.length?{extraFonts}:{}), ...(uiLanguage?{uiLanguage}:{}), ...(fallbackEncoding?{fallbackEncoding}:{}), ...(requireNativeIdentity?{requireNativeIdentity}:{}), ...(restrictRangeRects?{restrictRangeRects}:{}), ...(clientRectsNoise?{clientRectsNoise:true}:{}), ...(macAddress?{macAddress}:{}), ...(deviceName?{deviceName}:{}), ...(rtcRelay?{rtcRelay}:{}), ...(fullUserAgent?{fullUserAgent}:{}), ...(pinnedVersion?{pinnedVersion}:{}), ...(sansFamily?{sansFamily}:{}), ...(blockThirdPartyCookies?{blockThirdPartyCookies}:{}), ...(nativeWebglInfo?{nativeWebglInfo}:{}), ...(maskWebgl?{maskWebgl}:{}), ...(webglLabels?{webglLabels}:{}), ...(individual?{individualNoise:individual as ('canvas'|'audio')[]}:{}), ...(ipRegion?{ipRegion}:{}), ...(dns?{dns}:{}), ...(launchFlags?{launchFlags}:{}), ...(dnt!==undefined?{dnt}:{}), ...(titleFromProfile?{titleFromProfile}:{}), ...(startupPages?{startupPages}:{}), ...(noise.length ? {noise:noiseSurfaces.filter(k => noise.includes(k))} : {}), ...(fine.length ? {fineNoise:noiseSurfaces.filter(k=>fine.includes(k))} : {}), ...(geolocation ? {geolocation} : {}), ...(locationOrigins?{locationOrigins}:{}), ...(restrictions.length ? {restrictions} : {}), ...(hardware ? {hardware} : {}), ...(display ? {display} : {}), ...(graphics ? {graphics} : {}), ...(fonts ? {fonts} : {}) };
}

export function nativeRtcPolicy(choice:RtcPreference,proxied:boolean) {
  if(proxied || choice==='altered')return 'disable_non_proxied_udp';
  if(choice==='proxyOnly')throw Error('WebRTC: este modo exige um proxy configurado.');
  return choice==='blocked'?'inherit':choice;
}

export function assertRouteCompatible(settings: IdentitySettings, proxied: boolean) {
  if (!proxied && settings.mode==='manual' && (settings.ipRegion?.proxyLocale || settings.ipRegion?.requireProxy))
    throw Error('Identidade regional: configure um proxy para obter o idioma ou o fuso antes de abrir.');
  if (!proxied && settings.mode==='manual' && settings.webRTC==='proxyOnly')throw Error('WebRTC: este modo exige um proxy configurado.');
  if (proxied && settings.mode === 'manual' && ['default','default_public_interface_only','default_public_and_private_interfaces'].includes(settings.webRTC))
    throw new Error('O proxy exige restrição de UDP. Escolha WebRTC herdado ou restrito.');
}

export function contentHeader(settings: IdentitySettings): string | null {
  if (settings.mode === 'automatic' || !settings.languages.length) return null;
  return settings.languages.map((tag, index) => index ? tag + ';q=' + ((10 - index) / 10).toFixed(1) : tag).join(',');
}
