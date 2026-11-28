import {commonProtectedPorts,parseProtectedPorts} from '../shared/port-protection';
import {PredefinicoesPrivacidade} from './advanced/telas/PredefinicoesPrivacidade';
import {identidadeDaPredefinicao, validarPredefinicoesPrivacidade, type PredefinicaoPrivacidade} from '../shared/advanced/privacidade';
import {Card,Choices,More,type EditorTab} from './editor-controls';
import { chooseGraphicsPreset, gpuCapabilityReferences, resolveGraphicsPreset, type GraphicsPreset } from '../shared/gpu-capabilities';
import {drawLocalWebgl} from '../shared/local-webgl-catalog';
import {genericGraphicsLabels, type LocalWebgl} from '../shared/identity';
import type {Runtime} from '../shared/bridge';
import { useEffect, useImperativeHandle, useRef, type Ref, useState, type FormEvent } from 'react';
import { labelKeys,type WebGLLabels,optionalFontFamilies,launchArguments,fontMask,type OptionalFontFamily,allowedLaunchFlags,fallbackFamilies,type FallbackFamily,cpuLimits, memoryLimits, hardwareLimits, type IdentitySettings, type RtcPreference, type NoiseSurface, type LocationPolicy } from '../shared/identity';
import type { ProfileView } from '../shared/profiles';
import { restrictionKeys, restrictionLabels, type ApiRestriction } from '../shared/api-restrictions';
import { nativeDisplay, renderScales, usesCustomWindowSize, windowSizes, type DisplaySettings } from '../shared/display';

type ManualSettings = Extract<IdentitySettings,{mode:'manual'}>;
type NoiseSettings = Pick<ManualSettings,'noise'|'individualNoise'|'fineNoise'|'canvasStep'|'audioBits'>;

function resolveNoise(active: NoiseSurface[], previous: NoiseSettings): NoiseSettings {
  if (!active.length) return {};
  // Existing surfaces retain their saved settings, including the original standard preset.
  const added = active.filter(surface=>!previous.noise?.includes(surface));
  const individual = (previous.individualNoise ?? []).filter(surface=>active.includes(surface));
  const fine = (previous.fineNoise ?? []).filter(surface=>active.includes(surface));
  for (const surface of added) {
    if (surface === 'webglExport') fine.push(surface);
    else individual.push(surface);
  }
  return {
    noise:active,
    ...(individual.length ? {individualNoise:individual} : {}),
    ...(fine.length ? {fineNoise:fine} : {}),
    ...(active.includes('canvas') && previous.canvasStep ? {canvasStep:previous.canvasStep} : {}),
    ...(active.includes('audio') && previous.audioBits ? {audioBits:previous.audioBits} : {})
  };
}

export function IdentityEditor({ profile, done, workingChanged,applyMedia,installedVersion,generatorLimits,catalogLimits,tab, draft, proxied=!!profile.proxy }: { applyMedia?:(policy:import('../shared/media').MediaPolicy)=>void; catalogLimits?:import('../shared/fingerprint-pool').DisclosurePair; draft?:Ref<{read():IdentitySettings}>; proxied?:boolean; tab:EditorTab; installedVersion?:string|null; generatorLimits?:Runtime['generatorLimits']; profile: ProfileView; done(saved?:boolean): void; workingChanged(value:boolean): void }) {
  const [selectedMode, setMode] = useState<IdentitySettings['mode']>('automatic');
  const [uiLanguage,setUiLanguage]=useState<''|'fr'|'en-US'>('');
  const [scriptFonts,setScriptFonts]=useState(false);
  const [argumentText,setArgumentText]=useState('');
  const [maximized,setMaximized]=useState(false);
  const [languages, setLanguages] = useState('');
  const [rtc, setRtc] = useState<RtcPreference>('inherit');
  const [turnEndpoint,setTurnEndpoint]=useState('');
  const [ownLimits,setLimits] = useState(() => hardwareLimits(undefined));
  const mode=catalogLimits?'manual':selectedMode;
  const limits={cpu:ownLimits.cpu??catalogLimits?.cpu??null,memory:ownLimits.memory??catalogLimits?.memory??null};
  const [display,setDisplay] = useState(nativeDisplay);
  const customSize = usesCustomWindowSize(display);
  const [restrictions,setRestrictions] = useState<ApiRestriction[]>([]);
  const [portsText,setPortsText]=useState('');
  const [localWebgl, setLocalWebgl] = useState<LocalWebgl>();
  const [graphicsPreset, setGraphicsPreset] = useState<GraphicsPreset>();
  const [reduceGraphics,setReduceGraphics] = useState(false);
  const [extraFonts,setExtraFonts]=useState<OptionalFontFamily[]>([]);
  const [reduceFonts,setReduceFonts] = useState(false);
  const [restrictRects,setRestrictRects]=useState(false);
  const [clientRectsNoise,setClientRectsNoise] = useState(false);
  const [macAddress,setMacAddress] = useState('');
  const [deviceName,setDeviceName] = useState('');
  const [encoding,setEncoding]=useState<''|'UTF-8'|'windows-1252'>('');
  const [pinnedVersion,setPinnedVersion]=useState<string>();
  const [requireNative,setRequireNative]=useState(false);
  const [fullUserAgent,setFullUserAgent]=useState(false);
  const [noise,setNoise] = useState<NoiseSurface[]>([]);
  const [savedNoise,setSavedNoise] = useState<NoiseSettings>({});
  const [virtualAudio,setVirtualAudio]=useState({inputs:3,outputs:3});
  const [virtualCameras,setVirtualCameras]=useState<number>();
  const [sansFamily,setSansFamily]=useState<FallbackFamily|''>('');
  const [blockLocalNetwork,setBlockLocalNetwork]=useState(false);
  const [blockThirdParty,setBlockThirdParty]=useState(false);
  const [geoSites,setGeoSites]=useState('');
  const [locationPolicy,setLocationPolicy] = useState<LocationPolicy | ''>('');
  const [observer,setObserver]=useState('');
  const [proxyLocale,setProxyLocale]=useState(false);
  const [nativeZone,setNativeZone]=useState(false);
  const [zoneNeedsProxy,setZoneNeedsProxy]=useState(false);
  const [zoneIp,setZoneIp]=useState(false),[locationIp,setLocationIp]=useState(false);
  const [compatibleGraphics,setCompatibleGraphics]=useState(false);
  const [nativeWebglInfo,setNativeWebglInfo]=useState(false);
  const [maskWebgl,setMaskWebgl]=useState(false);
  const [labels,setLabels]=useState<WebGLLabels>();
  const [dns,setDns]=useState('');
  const [dark,setDark]=useState(false);
  const [reducedMotion,setReducedMotion]=useState(false);
  const [dnt,setDnt]=useState<''|'true'|'false'>('');
  const [titleFromProfile,setTitleFromProfile]=useState(false);
  const [startupPages,setStartupPages]=useState('');
  const [zone, setZone] = useState('');
  const [presets,setPresets]=useState<PredefinicaoPrivacidade[]>([]);
  const [presetsReady,setPresetsReady]=useState(false);
  const [presetDefault,setPresetDefault]=useState('anonimo');
  const [presetNotice,setPresetNotice]=useState('');
  useEffect(()=>{
    if(profile.id || profile.engine!=='privacy160')return;
    let active=true;
    window.desktop.advanced.call('listarPredefinicoesLocais',[]).then(raw=>{
      const items=validarPredefinicoesPrivacidade(raw.predefinicoesPrivacidade);
      if(active){setPresets(items);setPresetDefault(raw.predefinicaoPrivacidadePadrao);setPresetsReady(true);}
    }).catch(()=>{if(active)setPresetNotice('Não foi possível carregar as predefinições locais.');});
    return ()=>{active=false;};
  },[profile.id,profile.engine]);
  function applyPrivacyPreset(preset:PredefinicaoPrivacidade) {
    try {
      const requested=identidadeDaPredefinicao(preset.ajustes,proxied);
      if (preset.ajustes.identidadeNormal) {
        selectMode(requested.mode);
        if (requested.mode === 'manual') restoreManual(requested);
        if (preset.ajustes.midiaNormal) applyMedia?.(preset.ajustes.midiaNormal);
        setGraphicsPreset(requested.graphicsPreset);
        setLocalWebgl(requested.localWebgl);
        setPresetNotice('Identidade aplicada ao formulário: '+preset.nome+'.');
        return;
      }
      const policy=requested.mode==='manual'?requested:undefined;
      setMode('manual');
      setClientRectsNoise(!!policy?.clientRectsNoise);
      setMacAddress(policy?.macAddress??'');
      setDeviceName(policy?.deviceName??'');
      setNoise(policy?.noise??[]);setSavedNoise(policy??{});
      setRestrictions(current=>[...current.filter(key=>key==='webgl2'),...(policy?.restrictions??[])]);
      setDnt(policy?.dnt===true?'true':'');setBlockThirdParty(!!policy?.blockThirdPartyCookies);
      setBlockLocalNetwork(!!policy?.blockLocalNetwork);
      setPortsText(policy?.protectedPorts?.join(', ')??'');
      setRtc(policy?.webRTC??'inherit');setTurnEndpoint(policy?.rtcRelay?.endpoint??'');setLocationPolicy(policy?.geolocation??'');setGeoSites('');
      setReduceGraphics(!!policy?.graphics);setCompatibleGraphics(false);setNativeWebglInfo(false);
      setMaskWebgl(!!policy?.maskWebgl);setLabels(undefined);setLocalWebgl(undefined);
      setReduceFonts(!!policy?.fonts);setExtraFonts([]);
      setLimits(hardwareLimits(policy?.hardware));
      if (policy?.display) setDisplay(policy.display);
      if (policy?.languages.length) setLanguages(policy.languages.join(', '));
      if (policy?.referenceTimeZone) setZone(policy.referenceTimeZone);
      if (policy?.sansFamily) setSansFamily(policy.sansFamily);
      if (policy?.extraFonts) setExtraFonts(policy.extraFonts);
      if (policy?.virtualCameras) {
        setVirtualCameras(policy.virtualCameras);
        setVirtualAudio(policy.virtualAudio ?? {inputs:3,outputs:3});
      }
      setPresetNotice('Predefinição aplicada ao formulário: '+preset.nome+'. Você pode ajustar antes de criar.');
    }catch(e){setPresetNotice(e instanceof Error?e.message:'Falha ao aplicar a predefinição.');}
  }
  const fixed=useRef(new Set<string>());
  const [replaceFixed,setReplaceFixed]=useState(false);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  function restoreManual(settings:ManualSettings) {
    setPortsText(settings.protectedPorts?.join(', ')??'');
    fixed.current.clear();
    setLanguages(settings.languages.join(', '));
    setBlockLocalNetwork(!!settings.blockLocalNetwork);setRtc(settings.webRTC);setTurnEndpoint(settings.rtcRelay?.endpoint??'');setUiLanguage(settings.uiLanguage??'');setMaximized(!!settings.launchFlags?.includes('--start-maximized'));
    const hw=hardwareLimits(settings.hardware);
    setLimits(hw);
    if(hw.cpu!==null)fixed.current.add('cpu');
    if(hw.memory!==null)fixed.current.add('memory');
    if(settings.display)fixed.current.add('display');
    for(const field of ['canvas','audio','webglExport','fonts'])fixed.current.add(field);
    setDisplay(settings.display ?? nativeDisplay);
    setCompatibleGraphics(settings.graphics === 'compatible');
    setReduceGraphics(settings.graphics === 'reduced' || settings.graphics === 'compatible');
    setRestrictions(settings.restrictions ?? []);
    setReduceFonts(settings.fonts === 'reduced');setExtraFonts(settings.extraFonts??[]);
    setNativeWebglInfo(!!settings.nativeWebglInfo);setMaskWebgl(!!settings.maskWebgl);setLabels(settings.webglLabels);
    setObserver(settings.ipRegion?.endpoint??'');setZoneIp(!!settings.ipRegion?.zone);setLocationIp(!!settings.ipRegion?.location);
    setProxyLocale(!!settings.ipRegion?.proxyLocale);
    setDns(settings.dns??'');setReducedMotion(!!settings.launchFlags?.includes('--force-prefers-reduced-motion'));
    setArgumentText(settings.launchFlags?.filter(flag=>!allowedLaunchFlags.some(item=>item===flag)).join('\n')??'');
    setDark(!!settings.launchFlags?.includes('--force-dark-mode'));
    setDnt(settings.dnt===undefined?'':settings.dnt?'true':'false');
    setTitleFromProfile(!!settings.titleFromProfile);
    setStartupPages(settings.startupPages?.join('\n')??'');
    setRequireNative(!!settings.requireNativeIdentity);setScriptFonts(!!settings.scriptFonts);
    setRestrictRects(!!settings.restrictRangeRects);
    setClientRectsNoise(!!settings.clientRectsNoise);
    setMacAddress(settings.macAddress??'');setDeviceName(settings.deviceName??'');
    setEncoding(settings.fallbackEncoding??'');
    setFullUserAgent(!!settings.fullUserAgent);setPinnedVersion(settings.pinnedVersion);
    setNoise(settings.noise ?? []);
    setSavedNoise(settings);
    setVirtualCameras(settings.virtualCameras);setVirtualAudio(settings.virtualAudio??{inputs:3,outputs:3});
    setSansFamily(settings.sansFamily??'');setBlockThirdParty(!!settings.blockThirdPartyCookies);
    setLocationPolicy(settings.geolocation ?? '');setGeoSites(settings.locationOrigins?.join('\n')??'');
    setZone(settings.referenceTimeZone ?? '');
    setNativeZone(!!settings.ipRegion?.nativeZone);
    setZoneNeedsProxy(!!settings.ipRegion?.requireProxy);
  }
  function selectMode(value:string) {
    if(value==='automatic'){
      restoreManual({version:1,mode:'manual',languages:[],webRTC:'inherit',referenceTimeZone:null});
      fixed.current.clear();
      setReplaceFixed(false);
    }
    setMode(value==='manual'?'manual':'automatic');
  }
  useEffect(() => {
    if(!profile.id){setReady(true);return;}
    let active = true;
    window.desktop.profiles.getIdentity(profile.id).then(settings => {
      if (!active) return;
      setMode(settings.mode);
      setGraphicsPreset(settings.graphicsPreset);
      setLocalWebgl(settings.localWebgl);
      if (settings.mode === 'manual') {
        restoreManual(settings);
      }
      setReady(true);
    }).catch(() => { if (active) setError('Falha ao ler a identidade deste perfil.'); });
    return () => { active = false; };
  }, [profile.id]);

  function onlyDisclosurePreferences(current = restrictions) {
    return !portsText.trim() && !blockLocalNetwork && !scriptFonts && !proxyLocale && !requireNative && !restrictRects && !clientRectsNoise && !macAddress.trim() && !deviceName.trim() && !turnEndpoint.trim().trim() && !argumentText.trim() && !virtualCameras && !maximized && !uiLanguage && !encoding && !pinnedVersion && !fullUserAgent && !sansFamily && !blockThirdParty && !maskWebgl && !nativeWebglInfo && !compatibleGraphics && !zoneIp && !locationIp && !dns.trim() && !dark && !reducedMotion && dnt==='' && !titleFromProfile && !startupPages.trim() && !noise.length && !locationPolicy && !current.length && !languages.trim() && !zone.trim() && rtc === 'inherit' && !limits.cpu && !limits.memory &&
      !display.size && !display.scale && display.screen === 'monitor';
  }
  function drawFontList() {
    const [draw]=crypto.getRandomValues(new Uint32Array(1));
    const mask=(fontMask(extraFonts)+1+(draw%7))%8;
    setExtraFonts(optionalFontFamilies.filter((_,i)=>Boolean(mask & (1<<i))));
    setReduceFonts(true);
  }
  function drawFamily(){
    const options=fallbackFamilies.filter(f=>f!==sansFamily);
    const [draw]=crypto.getRandomValues(new Uint32Array(1));
    setSansFamily(options[draw%options.length]);
  }
  function drawLimits() {
    if(!generatorLimits)return;
    setMode('manual');
    const [draw]=crypto.getRandomValues(new Uint32Array(1));
    function availableLimits(values:readonly number[],key:'cpu'|'memory') {
      if(catalogLimits || (!replaceFixed && fixed.current.has(key)))return [limits[key]];
      // Prefer a disclosure ceiling below the largest available bucket.
      if(values.length>1)return values.slice(0,-1);
      return values.length ? [...values] : [null];
    }
    const cpus=availableLimits(generatorLimits.cpu,'cpu'),memoryOptions=availableLimits(generatorLimits.memory,'memory');
    const supported=cpus.flatMap(cpu=>memoryOptions.map(memory=>({cpu,memory})));
    const choices=supported.filter(pair=>pair.cpu!==limits.cpu || pair.memory!==limits.memory);
    setLimits(choices.length?choices[draw%choices.length]:supported[0]);
  }
  function read(): IdentitySettings {
    if(catalogLimits && (limits.cpu!==catalogLimits.cpu||limits.memory!==catalogLimits.memory))
      throw Error('Os limites fixados em Hardware divergem do registro. Escolha outro registro ou ajuste os campos em Hardware.');
    const args = [...new Set([
      ...allowedLaunchFlags.filter(f=>f==='--start-maximized'?maximized:f==='--force-dark-mode'?dark:reducedMotion),
      ...argumentText.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)
    ])];
    const launchFlags=mode==='manual' && args.length ? launchArguments(args) : undefined;
    const settings: IdentitySettings = mode === 'automatic' ? { version: 1, mode } : {
      version: 1, mode, languages: languages.trim() ? languages.split(',').map(tag => tag.trim()) : [],
      ...(portsText.trim()?{protectedPorts:parseProtectedPorts(portsText)}:{}), ...(blockLocalNetwork?{blockLocalNetwork:true}:{}), ...(scriptFonts?{scriptFonts:true}:{}), ...(uiLanguage?{uiLanguage}:{}), ...(encoding?{fallbackEncoding:encoding}:{}), ...(requireNative?{requireNativeIdentity:true}:{}), ...(restrictRects?{restrictRangeRects:true}:{}), ...(clientRectsNoise?{clientRectsNoise:true}:{}), ...(macAddress.trim()?{macAddress:macAddress.trim()}:{}), ...(deviceName.trim()?{deviceName:deviceName.trim()}:{}), ...(turnEndpoint.trim() ? {rtcRelay:{endpoint:turnEndpoint.trim()}} : {}), ...(fullUserAgent?{fullUserAgent:true}:{}), ...(pinnedVersion?{pinnedVersion}:{}), ...(sansFamily?{sansFamily}:{}), ...(blockThirdParty?{blockThirdPartyCookies:true}:{}),
      ...(nativeWebglInfo?{nativeWebglInfo:true}:{}),
      ...(maskWebgl?{maskWebgl:true,...(labels?{webglLabels:labels}:{})}:{}),
      ...resolveNoise(noise,savedNoise),
      ...((zoneIp||locationIp||proxyLocale)?{ipRegion:{endpoint:observer.trim(),zone:zoneIp,
        location:locationIp,...(proxyLocale && nativeZone?{nativeZone:true}:{}),...(zoneIp && zoneNeedsProxy?{requireProxy:true}:{}),...(proxyLocale?{proxyLocale:true}:{})}}:{}),
      ...(dns.trim()?{dns:dns.trim()}:{}), ...(launchFlags?{launchFlags}:{}),
      ...(dnt!==''?{dnt:dnt==='true'}:{}), ...(titleFromProfile?{titleFromProfile:true}:{}),
      ...(startupPages.trim()?{startupPages:startupPages.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)}:{}),
      ...(virtualCameras ? {virtualCameras,...(virtualAudio.inputs!==3 || virtualAudio.outputs!==3 ? {virtualAudio} : {})} : {}),
      ...(locationPolicy ? {geolocation:locationPolicy} : {}),
      ...(locationPolicy==='allow' && geoSites.trim()?{locationOrigins:geoSites.trim().split(/\s+/)}:{}),
      ...(restrictions.length ? {restrictions} : {}),
      ...(compatibleGraphics ? {graphics:'compatible'} : reduceGraphics ? {graphics:'reduced'} : {}),
      ...(reduceFonts ? {fonts:'reduced',extraFonts} : {}),
      ...(limits.cpu !== null || limits.memory !== null ? {hardware:limits} : {}), display, webRTC: rtc, referenceTimeZone: zoneIp ? null : zone.trim() || null
    };
    const nativeOnly = settings.mode === 'manual' && !proxyLocale && !reduceGraphics && !reduceFonts && onlyDisclosurePreferences();
    const identity: IdentitySettings = nativeOnly ? {version:1,mode:'automatic'} : settings;
    if (profile.engine !== 'privacy160') return identity;
    return {...identity, ...(graphicsPreset ? {graphicsPreset} : {}), ...(localWebgl ? {localWebgl} : {})};
  }
  useImperativeHandle(draft,()=>({read}));
  async function save(event:FormEvent){
    event.preventDefault();
    if(draft || !ready || saving)return;
    setError('');setSaving(true);workingChanged(true);
    try {
      const settings=read();
      await window.desktop.profiles.setIdentity(profile.id,settings);
      setSavedNoise(settings.mode==='manual'?settings:{});
      setSaving(false);workingChanged(false);done(true);
    }
    catch (cause) {
      setError(cause instanceof Error ? cause.message.replace(/^.*?Error: /, '') : 'Falha ao salvar a identidade.');
      setSaving(false); workingChanged(false);
    }
  }


  const external=profile.engine==='privacy160';
  function setReadback(key:NoiseSurface, block:ApiRestriction|null, mode:string){
    fixed.current.add(key);
    setNoise(current=>[...current.filter(surface=>surface!==key),...(mode==='noise'?[key]:[])]);
    if(block) setRestrictions(current=>[...current.filter(k=>k!==block),...(mode==='block'?[block]:[])]);
  }
  const metadata=compatibleGraphics?'compatible':maskWebgl?(labels?'declare':'mask'):nativeWebglInfo?'native':'off';
  function setMetadata(mode:string){
    setCompatibleGraphics(mode==='compatible');
    if(mode==='compatible')setReduceGraphics(true);
    setMaskWebgl(mode==='mask'||mode==='declare');setNativeWebglInfo(mode==='native');
    setLabels(mode==='declare'?{...genericGraphicsLabels}:undefined);
  }
  function selectScreen(screen:DisplaySettings['screen']){
    if(screen==='layout'){
      setMaximized(false);
      setDisplay({size:null,scale:display.scale,screen,layout:{screen:'1920x1080',viewport:'960x640'}});
    }else {
      const {layout, ...windowSettings} = display;
      setDisplay({...windowSettings,screen});
    }
  }
  const manual=mode==='manual';
  const directChoices=tab==='Hardware e Fingerprint'||tab==='Privacidade e Rede';
  const hardwareControls=<Card title="Hardware do perfil">
            <div className="field-pair">
            <label>CPU reportada<select value={limits.cpu ?? ''} onChange={e=>{fixed.current.add('cpu');setLimits({...ownLimits,cpu:Number(e.target.value)||null});}}>
              <option value="">Automático</option>{cpuLimits.map(n=><option key={n} value={n}>Até {n} processadores lógicos</option>)}</select></label>
            <label>Memória reportada<select value={limits.memory ?? ''} onChange={e=>{fixed.current.add('memory');setLimits({...ownLimits,memory:Number(e.target.value)||null});}}>
              <option value="">Automático</option>{memoryLimits.map(n=><option key={n} value={n}>Até {n} GiB</option>)}</select></label>
            </div>
            <button type="button" className="secondary" disabled={!generatorLimits} onClick={drawLimits}>Sortear novos limites de CPU e memória</button>

            <More label="Como funciona o sorteio">
              <small>Havendo mais de uma faixa, o gerador escolhe abaixo da maior disponível. Você pode selecionar a faixa superior manualmente.</small>
              <small>Cada limite reduz apenas o valor divulgado pelo navegador. Automático usa a leitura nativa daquele campo.</small>
            </More>
          </Card>;
  const interfaceLanguage=<label>Idioma da interface do Chromium<select value={uiLanguage} onChange={e=>setUiLanguage(e.target.value as typeof uiLanguage)}>
                  <option value="">Seguir o idioma de conteúdo</option><option value="fr">Francês</option><option value="en-US">Inglês dos EUA</option>
                </select></label>;
  const usesIpZone=zoneIp || (proxyLocale && !nativeZone && !zone.trim());
  const regionalChoice=<>
    <label><input type="checkbox" checked={manual && proxyLocale} onChange={e=>{
      setProxyLocale(e.target.checked);if(!e.target.checked)setNativeZone(false);
      if(e.target.checked){setMode('manual');if(!observer.trim())setObserver('https://ipwho.is/');}
    }}/>Configurar idioma e região automaticamente pelo IP do proxy</label>
    <small>{manual && proxyLocale?'Consulta a região na abertura. Idiomas de conteúdo manuais têm prioridade.':'Ative para usar a região do proxy quando ele estiver configurado.'}</small>
  </>;
  const localeFields=(<Card title="Idioma e fuso"><div className="locale-fields">
              <label>Idiomas de conteúdo HTTPS<input placeholder="pt-BR, en" value={languages} onChange={e => setLanguages(e.target.value)}/></label>
              {external && <>
                {interfaceLanguage}
              </>}
              <label>{profile.engine === 'privacy160' ? 'Fuso horário IANA' : 'Fuso horário de referência'}<input disabled={zoneIp} value={zone} placeholder="America/Sao_Paulo" onChange={e => setZone(e.target.value)}/></label>
              </div><More label="Como definir as preferências regionais"><small>Informe os idiomas em ordem, separados por vírgula. Para separar a interface dos sites, escolha um único idioma de conteúdo.</small><small>{profile.engine === 'privacy160' ? 'Deixe em branco para usar o fuso nativo.' : 'O Inspector compara essa referência com o fuso real do sistema.'}</small>
            </More></Card>);
  if(tab==='Geral')return external ? <>{draft && !profile.id && <Card title="Predefinição de privacidade">
      {presets.length>0 ? <label>Aplicar predefinição pessoal<select value="" disabled={!ready || saving} onChange={e=>{
        const preset=presets.find(item=>item.id===e.target.value);if(preset)applyPrivacyPreset(preset);
      }}><option value="">Escolher configuração</option>{presets.map(p=><option key={p.id} value={p.id}>{p.nome}</option>)}</select></label>
      : <small>Crie uma predefinição em Avançado → Configurações → Privacidade / Fingerprint.</small>}
      {presetsReady && <More label="Gerenciar predefinições pessoais"><PredefinicoesPrivacidade
        cfg={{predefinicoesPrivacidade:presets,predefinicaoPrivacidadePadrao:presetDefault}}
        salvar={async changes=>{
          try{
            await window.desktop.advanced.call('salvarPredefinicoesLocais',[changes]);
            const cfg=await window.desktop.advanced.call('listarPredefinicoesLocais',[]);
            setPresets(validarPredefinicoesPrivacidade(cfg.predefinicoesPrivacidade));
            setPresetDefault(cfg.predefinicaoPrivacidadePadrao);return true;
          }catch{return false;}
        }}/></More>}
      {presetNotice && <p role="status">{presetNotice}</p>}
    </Card>}<Card title="Região do perfil"><fieldset disabled={!ready || saving || profile.open}>{regionalChoice}</fieldset>{!draft && <footer><button disabled={!ready||saving||profile.open} onClick={save}>Salvar região</button></footer>}</Card></> : null;
  if(tab==='Proxy')return external && draft ? <fieldset disabled={!ready || saving}><Card title="Região do perfil">{regionalChoice}</Card></fieldset> : null;
  return <form className="identity-form" onSubmit={save}>
    <fieldset disabled={!ready || saving || profile.open}>
      {external && tab==='Hardware e Fingerprint' && <div className="identity-generator">
            <button type="button" className="secondary" disabled={!generatorLimits} onClick={()=>{
              setMode('manual');
              // Generating supported layout/hardware settings must never change the user's
              // privacy policy. Canvas, audio, WebGL, GPU metadata and fonts are explicit choices.
              drawLimits();
              if(localWebgl?.mode==='mask')setLocalWebgl(drawLocalWebgl(localWebgl.unmaskedRenderer));
              if((replaceFixed || !fixed.current.has('display')) && !maximized &&
                !argumentText.split(/\s+/).some(arg=>arg==='--start-fullscreen'||arg.startsWith('--window-position=')||arg.startsWith('--window-size=')))selectScreen('layout');
            }}>Gerar novo fingerprint</button>
            <small>{generatorLimits?'Sorteia CPU, memória e tela. Mantém os modos de privacidade escolhidos.':'Aguardando os limites de hardware disponíveis.'}</small>
            <More label="Opções de geração"><label><input type="checkbox" checked={replaceFixed} onChange={e=>setReplaceFixed(e.target.checked)}/>Substituir CPU, memória e tela manuais</label></More>
      </div>}
      <Choices label="Modo de identidade" value={mode} onChange={selectMode}
        options={[{value:'automatic',label:'Automático'},{value:'manual',label:'Manual'}]}/>
      {profile.open ? <p className="hint">Feche o perfil para editar a identidade.</p> :
        mode==='automatic' && <p className="hint">{directChoices?'Escolha uma preferência para personalizar o perfil.':'Selecione Manual para personalizar.'}</p>}
      <fieldset disabled={!manual && !directChoices} onChangeCapture={()=>{if(!manual && directChoices)setMode('manual');}}>
        {tab==='Hardware e Fingerprint' && external && <>
          <Card title="Imagem e áudio">
            {([['canvas','Canvas 2D','canvasReadback'],['audio','AudioContext','offlineAudio'],['webglExport','WebGL Image',null]] as const).map(([key,label,block])=>{
              const active=block && restrictions.includes(block)?'block':noise.includes(key)?'noise':'off';
              return <div className="surface" key={key}>
                <Choices label={label} value={active} onChange={v=>setReadback(key,block,v)}
                  options={[{value:'noise',label:'Noise'},{value:'off',label:'Off'},...(block?[{value:'block',label:'Block'}]:[])]}/>
              </div>;
            })}
            <small>Noise pode alterar imagens e áudio exportados. Use Off quando precisar de fidelidade. WebGL Image tem cobertura parcial: alguns formatos e operações permanecem nativos.</small>
            <More label="Alcance e restrições das APIs">
                <small>Noise altera as cópias RGBA8 e os arquivos exportados ou o resultado de áudio offline e as leituras do AnalyserNode (tempo e frequência, em ponto flutuante e na conversão para bytes). A imagem exibida e a reprodução em tempo real seguem nativas. Em WebGL, a política cobre PNG e readPixels RGBA8 na área visível do framebuffer padrão. O mesmo passo é usado para arrays e PBO nessa área, incluindo alinhamento, comprimento de linha e saltos de linhas e pixels. O WebGL 2 também reduz leituras de renderbuffers RGBA8, RGB8 e SRGB8_ALPHA8 da aplicação. No WebGL 2, a política também alcança leituras RGBA/UNSIGNED_BYTE de texturas normalizadas RGB8/RGBA8 e de superfícies RGBA4, RGB565 e RGB5_A1. Inteiros, texturas de ponto flutuante e leituras parciais dessa textura mantêm a semântica nativa. A leitura Canvas em float16 reduz bits da mantissa RGB e preserva o canal alfa.</small>
                {restrictionKeys.filter(key=>key==='webgl2').map(key=><label key={key}><input type="checkbox" checked={restrictions.includes(key)}
                  onChange={event=>{
                    const next=event.target.checked ? [...restrictions,key] : restrictions.filter(k=>k!==key);
                    setRestrictions(next);
                    if (!reduceGraphics && !reduceFonts && onlyDisclosurePreferences(next)) setMode('automatic');
                  }}/>{restrictionLabels[key]}</label>)}
                <small>Restringir Canvas impede a leitura de pixels 2D e a exportação de imagens. A transferência de ImageBitmap continua disponível para desenho. Editores de imagem, mixagem offline e aplicações 3D podem perder funções com as respectivas restrições.</small>
            </More>
          </Card>
          <Card title="Identificação gráfica">
            <Choices label="WebGL Metadata" value={metadata==='off'||metadata==='native'?'off':'mask'} options={[
              {value:'mask',label:'Mask'},{value:'off',label:'Off'}]}
              onChange={v=>setMetadata(v==='mask'?'compatible':v)}/>
            {metadata==='native' && <small>A abertura normal verifica a identificação WebGL antes de carregar as páginas do perfil.</small>}
            {metadata==='off' && <small>Off desativa a máscara de metadados; a extensão de identificação detalhada continua indisponível por padrão.</small>}
            {metadata==='mask' && <small>Proteção estrita: os identificadores podem ficar indisponíveis. Para fornecer rótulos genéricos, escolha Reduzido compatível nas opções avançadas.</small>}
            {(labels || compatibleGraphics) && <p>Fabricante declarado: {(labels??genericGraphicsLabels).unmaskedVendor} · Renderizador declarado: {(labels??genericGraphicsLabels).unmaskedRenderer}</p>}
            <Choices label="WebGPU" value={restrictions.includes('webgpu')?'blocked':reduceGraphics?'reduced':'automatic'}
              options={[{value:'automatic',label:'Real',disabled:compatibleGraphics},{value:'reduced',label:'Reduzido',disabled:nativeWebglInfo},{value:'blocked',label:'Bloquear'}]}
              onChange={v=>{
                setRestrictions(current=>[...current.filter(key=>key!=='webgpu'),...(v==='blocked'?['webgpu' as const]:[])]);
                if(v!=='blocked'){
                  setReduceGraphics(v==='reduced'||compatibleGraphics);
                }
              }}/>
            <small>{restrictions.includes('webgpu')?'Bloqueia a obtenção de adaptadores WebGPU; aplicações que dependem deles podem não funcionar.':reduceGraphics?'Reduz os identificadores, mas não oculta todos os recursos e limites do adaptador.':'WebGPU mantém os dados nativos do adaptador.'}</small>
            {compatibleGraphics && <small>Mask usa identificadores genéricos e exige WebGPU reduzido ou bloqueado.</small>}
            {nativeWebglInfo && <small>Para reduzir WebGPU, desative a divulgação real de WebGL nas opções avançadas.</small>}
            <More label="Opções avançadas de GPU">
            <label><input type="checkbox" disabled={reduceGraphics} checked={metadata==='native'} onChange={e=>setMetadata(e.target.checked?'native':'off')}/>Divulgar fabricante e renderizador reais</label>
            {!['off','native'].includes(metadata) && <label>Tipo de proteção<select value={metadata} onChange={e=>setMetadata(e.target.value)}>
              <option value="mask">Ocultar identificadores</option><option value="compatible">Reduzido compatível · genéricos</option>
              <option value="declare">Editar quatro rótulos</option></select></label>}
            {reduceGraphics && <small>Para divulgar a GPU real, use informações gráficas automáticas.</small>}
            {compatibleGraphics && <small>O WebGL informa Generic e Generic Renderer. O WebGPU oculta fabricante, arquitetura, dispositivo e descrição. Os recursos e limites de renderização continuam disponíveis.</small>}
            {nativeWebglInfo && <small>Todos os sites deste perfil poderão consultar os identificadores WebGL fornecidos pelo driver.</small>}
            {labels && <fieldset><legend>Rótulos WebGL declarados</legend>{labelKeys.map(k=><label key={k}>{k}
              <input maxLength={120} value={labels[k]} onChange={e=>setLabels({...labels,[k]:e.target.value})}/></label>)}
              <small>O modo declarado disponibiliza a extensão com os rótulos informados. O adaptador e as capacidades de renderização continuam os do computador.</small></fieldset>}
            </More>
          </Card>
          {hardwareControls}
          <More label="MAC e nome do dispositivo (metadados do perfil)">
            <label>MAC de referência (Manual)<input value={macAddress} placeholder="02:00:00:00:00:01" onChange={e=>setMacAddress(e.target.value)}/></label>
            <label>Nome de referência (Manual)<input value={deviceName} maxLength={15} placeholder="STUDIO-PC" onChange={e=>setDeviceName(e.target.value)}/></label>
            <small>Referências locais copiadas para o Avançado. Sites podem receber identificadores de mídia por origem e, com permissão, rótulos dos dispositivos. Esses campos não substituem esses dados.</small>
          </More>
        </>}
        {tab==='Privacidade e Rede' && <>
          {external && <Card title="Acesso de sites à rede local">
            <label><input type="checkbox" checked={blockLocalNetwork} onChange={e=>{setMode('manual');setBlockLocalNetwork(e.target.checked);}}/>Bloquear pedidos de acesso à rede local e ao loopback</label>
            <small>Aplica-se às requisições sujeitas à permissão de rede local do Chromium. As portas do Windows continuam sob controle do sistema.</small>
            <label>Portas TCP bloqueadas<input value={portsText} placeholder="Ex.: 3389, 5900" onChange={e=>{setMode('manual');setPortsText(e.target.value);}}/></label>
            <button type="button" onClick={()=>{setMode('manual');setPortsText(commonProtectedPorts.join(', '));}}>Usar lista sugerida</button>
            <small>Bloqueia conexões TCP do perfil nessas portas, com ou sem proxy externo.</small>
          </Card>}
          <Card title="Conexão em tempo real">
            <Choices label="WebRTC" value={rtc} onChange={v=>setRtc(v as RtcPreference)} options={[
              {value:'altered',label:'Alterado (UDP restrito)',disabled:!external},{value:'default',label:'Real',disabled:proxied},
              {value:'disable_non_proxied_udp',label:'Restringir UDP fora do proxy'},
              {value:'blocked',label:'Desativado',disabled:!external},{value:'proxyOnly',label:'Somente proxy'}
            ]}/>
            <small>Alterado restringe UDP fora do proxy e preserva o ICE nativo. {proxied?'Real exige uma rota direta.':rtc==='proxyOnly'?'Cadastre um proxy antes de abrir o perfil.':''} {!external && 'Desativado exige o motor externo.'}</small>
            {external && <More label="WebRTC Manual — servidor TURN">
              <small>Permite somente esse relay em páginas HTTP(S) compatíveis. A página fornece a autenticação. Sem servidor correspondente, a chamada não conecta.</small>
              <label>Servidor TURN TCP/TLS<input value={turnEndpoint} placeholder="turns:relay.exemplo.com:5349?transport=tcp" onChange={e=>setTurnEndpoint(e.target.value)}/></label>
              <button type="button" onClick={()=>{setTurnEndpoint('');}}>Desativar relay manual</button>
              <small>O servidor TURN aloca o endereço ICE. Para TLS, use turns:servidor ou informe também a porta. Selecione uma política que restrinja UDP fora do proxy.</small>
            </More>}
            <More label={({inherit:'Herdar a política da rota',default_public_interface_only:'Interface pública padrão',default_public_and_private_interfaces:'Interfaces pública e privada',disable_non_proxied_udp:'UDP restrito à rota'} as Record<string,string>)[rtc]??'Políticas avançadas de conexão'}>
              <small>Real permite conexões diretas. O Chromium usa mDNS para ocultar endereços locais quando aplicável. Somente proxy exige uma rota e restringe UDP fora dela.</small>
              <label>Política de conexão<select value={rtc} onChange={e=>setRtc(e.target.value as RtcPreference)}>
              {profile.engine==='privacy160' && <option value="blocked">Bloquear conexões WebRTC</option>}
              <option value="proxyOnly">Exigir proxy e restringir UDP fora dele</option>
              {external && <option value="altered">Alterado (UDP restrito)</option>}
              <option value="inherit">Herdar da rota do perfil</option>
              <option value="default" disabled={proxied}>Padrão do Chromium (conexão direta)</option>
              <option value="default_public_interface_only" disabled={proxied}>Somente interface pública padrão</option>
              <option value="default_public_and_private_interfaces" disabled={proxied}>Interfaces pública e privada da rota padrão</option>
              <option value="disable_non_proxied_udp">Restringir UDP fora do proxy</option>
              </select></label></More>
            </Card>
            {external && <>
              <Card title="Localização">
                {regionalChoice}
                <label><input type="checkbox" checked={usesIpZone} onChange={e=>{
                  setNativeZone(proxyLocale && !e.target.checked);
                  setZoneIp(e.target.checked);setZoneNeedsProxy(e.target.checked);
                  if(e.target.checked && !observer.trim())setObserver('https://ipwho.is/');
                }}/>Usar fuso do IP</label>
                {zoneIp && <small>{zoneNeedsProxy?'A abertura exige a rota do proxy.':'Usa a rota salva do perfil.'}</small>}
                <Choices label="Geolocalização" value={locationPolicy} onChange={v=>setLocationPolicy(v as LocationPolicy|'')} options={[
                 {value:'',label:'Nativa'},{value:'ask',label:'Perguntar'},{value:'allow',label:'Permitir'},{value:'block',label:'Bloquear'}]}/>
                {(locationPolicy==='ask'||locationPolicy==='block') && <small>Na abertura normal, esta é a permissão padrão. Decisões anteriores do site e permissões do Windows também se aplicam.</small>}
                {profile.id && <button type="button" className="secondary" onClick={()=>void window.desktop.profiles.nativeSettings(profile.id,'location').catch(e=>setError(e.message))}>Gerenciar consentimento por site no Chromium</button>}
                {locationPolicy==='allow' && <label>Origens HTTPS autorizadas por você<textarea value={geoSites} onChange={e=>setGeoSites(e.target.value)} placeholder="https://exemplo.com"/><small>Na abertura normal, informe um site HTTPS por linha. Outros sites mantêm suas permissões. A localização física depende do Windows. Sem sites, a permissão global exige Laboratório.</small></label>}
                <More label="Região pela saída de rede">
                  <label><input type="checkbox" checked={locationIp} onChange={e=>{setLocationIp(e.target.checked);if(e.target.checked && !observer.trim())setObserver('https://ipwho.is/');}}/>Usar coordenadas aproximadas do IP (Laboratório)</label>
                  {(zoneIp||locationIp||proxyLocale) && <><label>Serviço regional HTTPS<input required type="url" value={observer} onChange={e=>setObserver(e.target.value)}/></label>
                  <small>Ao abrir, o serviço receberá uma consulta pela rota do perfil. A localização exige coordenadas e precisão em metros. A permissão de cada site continua separada.</small></>}
                </More>
              </Card>
              <Card title="DNS personalizado">
                <label>DNS sobre HTTPS (POST)<input type="url" value={dns} onChange={e=>setDns(e.target.value)} placeholder="https://resolver.exemplo/dns-query"/></label>
                <small>{proxied?'Com um resolvedor personalizado, a consulta passa pelo proxy antes da conexão ao destino.':'Em branco usa o DNS nativo. O resolvedor escolhido recebe as consultas da conexão direta.'}</small>
                <More label="Detalhes do resolvedor"><small>Use um endpoint HTTPS de DNS por POST. O modo seguro exige o resolvedor configurado. A consulta regional usa o mesmo resolvedor. Apenas o endereço do próprio serviço DNS precisa de resolução inicial.</small></More>
              </Card>
            </>}
          </>}
          {tab==='Navegador' && <>
            <Card title="Versão e plataforma">
              <div className="setting-value"><strong>Sistema operacional</strong><span>Windows · nativo</span></div>
              <label><input type="checkbox" disabled={!pinnedVersion && !installedVersion} checked={!!pinnedVersion}
                onChange={e=>setPinnedVersion(e.target.checked?installedVersion??undefined:undefined)}/>
                Exigir a versão instalada para navegar · {pinnedVersion??installedVersion??'indisponível'}</label>
              {pinnedVersion && installedVersion && pinnedVersion!==installedVersion && <button type="button"
                onClick={()=>setPinnedVersion(installedVersion)}>Atualizar exigência para Chromium {installedVersion}</button>}
              {external && <>
                <label><input type="checkbox" checked={requireNative} onChange={e=>setRequireNative(e.target.checked)}/>Exigir versão e plataforma nativas verificadas antes de navegar</label>
                <Choices label="Versão no User-Agent" value={fullUserAgent?'full':'native'} options={[{value:'native',label:'Padrão (reduzida)'},{value:'full',label:'Completa'}]} onChange={v=>setFullUserAgent(v==='full')}/>
                <More label="Divulgação da versão"><small>A opção expõe a versão instalada aos sites. Desmarcada, vale a redução padrão do Chromium.</small></More>
              </>}
            </Card>
            {external && <>
              <div onChangeCapture={()=>fixed.current.add('display')}><Card title="Janela e tela">
                <Choices label="Tela" value={display.screen} options={[{value:'monitor',label:'Automático'},{value:'workArea',label:'Área útil'},{value:'layout',label:'Personalizado'}]} onChange={v=>selectScreen(v as DisplaySettings['screen'])}/>
                {display.layout && <label>Resolução (px CSS)<input required value={display.layout.screen} onChange={e=>setDisplay({...display,layout:{...display.layout!,screen:e.target.value}})}/></label>}
                <More label="Janela, escala e área de conteúdo">
                <label><input type="checkbox" disabled={!!display.layout} checked={maximized} onChange={e=>{setMaximized(e.target.checked);if(e.target.checked)setDisplay({screen:display.screen,scale:display.scale,size:null});}}/>Abrir janela maximizada</label>
                <label>Tamanho inicial da janela (DIP)<select disabled={maximized||!!display.layout} value={customSize?'custom':display.size ?? ''} onChange={e=>{
                  const size=e.target.value;
                  setDisplay({screen:display.screen,scale:display.scale,...(size==='custom' ? {size:'1280x720',sizeMode:'custom'} : {size:size || null})});}}>
                  <option value="">Automático</option>{windowSizes.map(s=><option value={s} key={s}>{s.replace('x',' × ')}</option>)}<option value="custom">Personalizado</option></select></label>
                {customSize && <label>Dimensões externas em DIP<input required value={display.size??''} title="Largura de 640 a 8192 DIP e altura de 480 a 4320 DIP" placeholder="1280x720" onChange={e=>setDisplay({...display,size:e.target.value})}/></label>}
                <label>Escala de renderização<select value={display.scale ?? ''} onChange={e=>setDisplay({...display,scale:(Number(e.target.value)||null) as DisplaySettings['scale']})}>
                  <option value="">Automático</option>{renderScales.map(n=><option value={n} key={n}>{100*n}%</option>)}</select></label>
                <label>Tela reportada<select value={display.screen} onChange={e=>selectScreen(e.target.value as DisplaySettings['screen'])}>
                  <option value="monitor">Automático · monitor inteiro</option><option value="workArea">Área útil do monitor</option>
                  <option value="layout">Tela personalizada para teste de layout</option></select></label>
                {display.layout && <fieldset><legend>Emulação de tela pelo Chromium</legend>
                  {(['screen','viewport'] as const).map(key=><label key={key}>{key==='screen'?'Resolução de tela (px CSS)':'Área de conteúdo fixa (px CSS)'}
                    <input required value={display.layout![key]} onChange={e=>setDisplay({...display,layout:{...display.layout!,[key]:e.target.value}})}/></label>)}
                  <small>A área de conteúdo permanece fixa ao redimensionar a janela. A escala padrão deste modo é 100%. O monitor físico continua sob controle do Windows.</small>
                </fieldset>}
                <small>A janela inclui as bordas e a barra do navegador. A área útil exclui o espaço reservado pelo Windows. O Inspector mede a área de conteúdo separadamente.</small>
              </More>
              </Card>
              </div>{localeFields}<div onChangeCapture={()=>fixed.current.add('fonts')} onClickCapture={e=>{if((e.target as HTMLElement).closest('button'))fixed.current.add('fonts');}}><Card title="Fontes">
                <Choices label="Fontes locais" value={reduceFonts?'reduced':'automatic'} options={[{value:'automatic',label:'Automático'},{value:'reduced',label:'Protegido'}]} onChange={v=>setReduceFonts(v==='reduced')}/>
              </Card>
              <Card title="Privacidade de texto">
                <Choices label="Client Rects" value={clientRectsNoise?'noise':'native'} options={[{value:'native',label:'Real / nativo'},{value:'noise',label:'Precisão reduzida (⅛ px)'}]} onChange={value=>setClientRectsNoise(value==='noise')}/>
                <small>Arredonda leituras de caixas visíveis em páginas HTTP e HTTPS. O layout e as caixas vazias permanecem nativos.</small>
                <label><input type="checkbox" checked={scriptFonts} onChange={e=>setScriptFonts(e.target.checked)}/>Usar fontes locais de referência para chinês simplificado, japonês, coreano e devanágari</label>
                <small>A escolha se aplica à família genérica sans-serif. Seleção e edição usam a geometria nativa. A política de fontes continua independente.</small>
                {restrictRects && <button type="button" onClick={()=>setRestrictRects(false)}>Remover preferência antiga de restrição de Range</button>}
              </Card>
              <More label="Fontes e codificação">
                <label>Codificação de HTML sem charset<select value={encoding} onChange={e=>setEncoding(e.target.value as typeof encoding)}>
                  <option value="">Automático</option><option value="UTF-8">Unicode (UTF-8)</option><option value="windows-1252">Ocidental (Windows-1252)</option>
                </select></label><small>Em HTML, a escolha manual substitui a detecção estatística. O BOM e a codificação declarada pela página têm prioridade.</small>
                <button type="button" className="secondary" onClick={drawFamily}>Sortear família CSS sans-serif</button>
                <label>Fonte CSS sans-serif<select value={sansFamily} onChange={e=>setSansFamily(e.target.value as FallbackFamily|'')}>
                  <option value="">Automático</option>{fallbackFamilies.map(f=><option key={f}>{f}</option>)}</select></label>
                <small>Define a família genérica para o script comum. Fontes explícitas de sites e substituições por glifo continuam disponíveis.</small>

                <button type="button" className="secondary" onClick={drawFontList}>Sortear lista de fontes locais</button>
                {reduceFonts && <fieldset><legend>Famílias adicionais permitidas</legend>{optionalFontFamilies.map(f=><label key={f}>
                  <input type="checkbox" checked={extraFonts.includes(f)} onChange={e=>setExtraFonts(current=>e.target.checked?[...current,f]:current.filter(item=>item!==f))}/>{f}
                </label>)}</fieldset>}
                <small>O modo reduzido mantém 11 famílias de base para texto, símbolos e emoji. As famílias adicionais participam da seleção e da enumeração. Fontes fornecidas pela página continuam disponíveis.</small>
              </More>
              </div><More label="Dispositivos de mídia">
                <label>Dispositivos de captura<select value={virtualCameras??''} onChange={e=>setVirtualCameras(Number(e.target.value)||undefined)}>
                  <option value="">Dispositivos do sistema</option>{Array.from({length:10},(_,i)=><option key={i} value={i+1}>{i+1} câmera(s) sintética(s) e áudio de teste do Chromium</option>)}
                </select></label><small>Os dispositivos de teste produzem mídia sintética. O site precisa ter permissão para capturar. Os sites só veem as informações liberadas para a origem.</small>
                {virtualCameras && <fieldset><legend>Enumeração de áudio sintético</legend>
                  {(['inputs','outputs'] as const).map(key=><label key={key}>{key==='inputs'?'Entradas de áudio sintéticas':'Saídas de áudio sintéticas'}
                    <select value={virtualAudio[key]} onChange={e=>setVirtualAudio({...virtualAudio,[key]:Number(e.target.value)})}>
                      {Array.from({length:11},(_,n)=><option key={n}>{n}</option>)}</select></label>)}
                  <small>Quando há dispositivos, o total inclui a entrada ou saída padrão. A lista de saídas é de teste e não cria alto-falantes no Windows.</small>
                </fieldset>}
              </More>
            </>}
            {!external && localeFields}
          </>}
          {tab==='Outros' && external && <>
            <Card title="Sistema e idioma"><div className="setting-value"><strong>Sistema operacional</strong><span>Windows · nativo</span></div>{interfaceLanguage}</Card>
            {hardwareControls}
          <More label="MAC e nome do dispositivo (metadados do perfil)">
            <label>MAC de referência (Manual)<input value={macAddress} placeholder="02:00:00:00:00:01" onChange={e=>setMacAddress(e.target.value)}/></label>
            <label>Nome de referência (Manual)<input value={deviceName} maxLength={15} placeholder="STUDIO-PC" onChange={e=>setDeviceName(e.target.value)}/></label>
            <small>Referências locais copiadas para o Avançado. Sites podem receber identificadores de mídia por origem e, com permissão, rótulos dos dispositivos. Esses campos não substituem esses dados.</small>
          </More>
            <Card title="Inicialização">
              <label><input type="checkbox" checked={titleFromProfile} onChange={e=>setTitleFromProfile(e.target.checked)}/>Nome do perfil na janela</label>
              <label>Abas HTTPS adicionais na abertura<textarea rows={2} value={startupPages} onChange={e=>setStartupPages(e.target.value)} placeholder="Uma URL por linha"/></label>
              <More label="Argumentos do Chromium">
                <label><input type="checkbox" checked={reducedMotion} onChange={e=>setReducedMotion(e.target.checked)}/>Argumento de inicialização · --force-prefers-reduced-motion</label>
                <label><input type="checkbox" checked={dark} onChange={e=>setDark(e.target.checked)}/>Preferir tema escuro · --force-dark-mode</label>
                <label>Argumentos personalizados do Chromium<textarea value={argumentText} rows={3}
                  placeholder="--window-position=80,60" onChange={e=>setArgumentText(e.target.value)}/></label>
                <small>Um argumento por linha. Aceita --window-size=L,A, --window-position=X,Y, --disable-smooth-scrolling, --force-dark-mode,
                  --mute-audio, --enable-smooth-scrolling, --autoplay-policy=document-user-activation-required, --force-prefers-reduced-motion, --start-maximized, --start-fullscreen e --restore-last-session. A restauração reabre as abas HTTPS
                  registradas durante a navegação, inclusive após fechar a janela do navegador, depois de conferir a rota e a identidade. Formulários e histórico de cada aba ficam de fora.</small>
              </More>
            </Card>
            <Card title="Preferência de rastreamento">
              <label>Do Not Track<select aria-label="Do Not Track" value={dnt} onChange={e=>setDnt(e.target.value as typeof dnt)}>
                <option value="">Preferência nativa</option><option value="true">Enviar DNT</option><option value="false">Desativar DNT</option>
              </select></label>
            </Card>
          </>}
          {tab==='Extensões e Cookies' && external && <>
            <Card title="Privacidade de cookies">
              <label><input type="checkbox" checked={blockThirdParty} onChange={e=>setBlockThirdParty(e.target.checked)}/>Bloquear cookies de terceiros não particionados</label>
            </Card>
          </>}
      </fieldset>
      {external && tab==='Hardware e Fingerprint' && <Card title="Prévia do perfil">
        <dl className="profile-preview" aria-label="Configuração prevista">
          <dt>CPU</dt><dd>{manual && limits.cpu?'Até '+limits.cpu+' processadores lógicos':'Nativa'}</dd>
          <dt>Memória</dt><dd>{manual && limits.memory?'Até '+limits.memory+' GiB':'Nativa'}</dd>
          <dt>Resolução</dt><dd>{manual && display.layout?display.layout.screen.replace('x',' × ')+' px CSS':manual && display.screen==='workArea'?'Área útil do monitor':'Monitor da janela (nativo)'}</dd>
          <dt>Idioma</dt><dd>{manual && languages.trim() || (manual && proxyLocale?'Pelo IP na abertura':'Nativo')}</dd>
          <dt>Fuso</dt><dd>{manual && !zoneIp && zone.trim() || (manual && usesIpZone?'Pelo IP na abertura':'Nativo')}</dd>
          {manual && display.layout && <><dt>Área de conteúdo</dt><dd>{display.layout.viewport.replace('x',' × ')} px CSS</dd></>}
          <dt>Canvas 2D</dt><dd>{manual && restrictions.includes('canvasReadback')?'Block':manual && noise.includes('canvas')?'Noise':'Off'}</dd>
          <dt>AudioContext</dt><dd>{manual && restrictions.includes('offlineAudio')?'Block':manual && noise.includes('audio')?'Noise':'Off'}</dd>
          <dt>WebGL Image</dt><dd>{manual && noise.includes('webglExport')?'Noise':'Off'}</dd>
          <dt>WebGPU</dt><dd>{manual && restrictions.includes('webgpu')?'Block':manual && (reduceGraphics||compatibleGraphics)?'Reduzido':'Real'}</dd>
          <dt>Referência do Inspector</dt><dd>{resolveGraphicsPreset(graphicsPreset).label}</dd>
          <dt>GPU declarada</dt><dd>{manual && (compatibleGraphics||labels)?(labels??genericGraphicsLabels).unmaskedVendor+' · '+(labels??genericGraphicsLabels).unmaskedRenderer:manual && metadata==='mask'?'Proteção estrita':'Sem rótulos declarados'}</dd>
        </dl>
      </Card>}
      {external && tab === 'Hardware e Fingerprint' && <More label="Diagnóstico WebGL local (simulação)">
        <Choices label="Modo do diagnóstico WebGL local" value={localWebgl?.mode ?? 'off'}
          options={[{value:'mask',label:'Mask'},{value:'off',label:'Off'}]}
          onChange={mode => {
            if (mode === 'mask') setLocalWebgl(localWebgl ? {...localWebgl, mode} : drawLocalWebgl(labels?.unmaskedRenderer));
            else if (localWebgl) setLocalWebgl({...localWebgl, mode:'off'});
          }}/>
        {localWebgl && <details><summary>Rótulos selecionados</summary>
          <dl>{labelKeys.map(key => <div key={key}><dt>{key}</dt><dd>{localWebgl[key]}</dd></div>)}</dl>
        </details>}
        <small>Mask usa os rótulos sorteados na simulação do Inspector da janela normal. Off mostra a leitura do contexto.</small>
      </More>}
      {external && tab === 'Hardware e Fingerprint' && <More label="Referência gráfica do Inspector">
        <Choices label="Referência para WebGL e WebGPU" value={graphicsPreset?.mode ?? 'real'}
          options={[{value:'real',label:'Dispositivo real'},{value:'manual',label:'Escolher do catálogo'},{value:'automatic',label:'Seleção automática'}]}
          onChange={value => {
            if (value === 'real') setGraphicsPreset(undefined);
            else if (value === 'automatic') setGraphicsPreset(chooseGraphicsPreset());
            else setGraphicsPreset({ mode:'manual', id: graphicsPreset?.id ?? gpuCapabilityReferences[0].id });
          }}/>
        {graphicsPreset?.mode === 'manual' && <label>Preset do catálogo<select value={graphicsPreset.id} onChange={event => {
          const entry = gpuCapabilityReferences.find(ref => ref.id === event.target.value);
          if (entry) setGraphicsPreset({mode:'manual', id:entry.id});
        }}>{gpuCapabilityReferences.map(ref => <option key={ref.id} value={ref.id}>{ref.label}</option>)}</select></label>}
        {graphicsPreset?.mode === 'automatic' && <p>{resolveGraphicsPreset(graphicsPreset).label}{' '}
          <button type="button" onClick={() => setGraphicsPreset(chooseGraphicsPreset())}>Selecionar novamente</button></p>}
        <small>A referência acompanha as leituras das duas APIs. As capacidades do dispositivo e as políticas de divulgação são independentes desta escolha.</small>
      </More>}
    </fieldset>
    {tab==='Hardware e Fingerprint' && profile.observation && <div className="observed"><strong>Última medição</strong><p>{profile.observation.languages.join(', ')} · {profile.observation.zone ?? 'Fuso indisponível'}</p><p>{profile.observation.cpu ?? '—'} processadores lógicos · {profile.observation.memory ?? '—'} GiB reportados</p></div>}
    {error && <p role="alert">{error}</p>}
    {!draft && <footer><button type="button" className="secondary" disabled={saving} onClick={()=>done()}>Cancelar</button>
      <button disabled={!ready || saving || profile.open}>Salvar identidade</button></footer>}
  </form>;

}
