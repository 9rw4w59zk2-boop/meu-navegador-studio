import {normalRegion,postRenewal} from './normal-region';
import {applyScriptFonts,normalFont,normalLanguages,normalNetworkPreferences} from './normal-preferences';
import {normalLayoutBinary} from './normal-runtime';
import {checkNormalPolicies,ensureIdle,normalBrowser,type NormalBrowser} from './normal-browser';
import { resolveGraphicsPreset, type ResolvedGraphicsPreset } from '../shared/gpu-capabilities';
import {serveNormalInspector} from './normal-inspector';
import {acquireSessionLock,type SessionLock} from './shared-session-lock';
import {compareAgent,verifyNativeAgent,readAgent,type HeadersRead} from '../shared/browser-identity';
import {log} from './log';
import {dimensions} from '../shared/display';
import {profilePattern} from '../shared/profile-pattern';
import {assertRouteCompatible,genericGraphicsLabels,labelKeys,fontMask} from '../shared/identity';
import {nativeRtcPolicy} from '../shared/identity';
import type {CookieFormat,ExtensionChange} from '../shared/profiles';
import {cookieArchive,editableCookies,changeCookie,removeCookie} from './cookie-archive';
import {readIpRegion} from './ip-region';
import {randomUUID} from 'node:crypto';
import {applyDns,applyDnt,applyProfilePreference} from './native-preferences';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { app, safeStorage } from 'electron';
import { chromium, type BrowserContext, type Page } from 'playwright-core';
import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdir, mkdtemp, rm, readFile, stat, readdir, writeFile, unlink } from 'node:fs/promises';
import { isIP } from 'node:net';
import type { CookieScope, EngineState, Profile } from '../shared/profiles';
import { hardwareLimits, type IdentitySettings } from '../shared/identity';
import { observeRegion, sampleInstants, validateRegionalLocale, verifyRegion } from '../shared/regional';
import type { ExternalMeasurement } from '../shared/external-inspector';
import { httpsAddress } from '../shared/address';
import { endpointOf } from './proxy-manager';
import { ProfileStore, profileId } from './profile-store';
import { serveInspector } from './external-inspector';
import {bindChecker} from './checker-visit';
import { bindRtcDiagnostic } from './rtc-inspector';
import {profileProxyBridge,type ProfileBridge} from './profile-proxy-bridge';
import {unseal} from './proxy-credentials';
import {applyMedia,resetMediaSites} from './media-permissions';
import {proxyErrors,socksRequiresLogin} from './proxy-tunnel';

const executable = resolve(__dirname, '../runtime/Privacy160/chrome.exe');
const supportedVersion='160.0.8176.0';
async function fileVersions(files:string[]):Promise<(string|null)[]> {
  try {
    const query='$files=ConvertFrom-Json $env:PRIVACY160_VERSION_FILES; $rows=@(foreach($f in $files){ $item=Get-Item -LiteralPath $f -ErrorAction SilentlyContinue; [string]$item.VersionInfo.ProductVersion }); ConvertTo-Json -InputObject $rows -Compress';
    const {stdout}=await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-Command',query],
      {env:{...process.env,PRIVACY160_VERSION_FILES:JSON.stringify(files)},windowsHide:true,timeout:20000});
    const versions:unknown=JSON.parse(stdout);
    if(Array.isArray(versions) && versions.length===files.length)
      return versions.map(v=>typeof v==='string' && /^\d+(?:\.\d+){3}$/.test(v)?v:null);
  }catch{}
  return files.map(()=>null);
}
export async function installedPrivacyVersion(){
  const [version]=await fileVersions([executable]);
  return version===supportedVersion?version:null;
}
export async function installedRuntimeInventory(packages:readonly {name:string;file:string;expected:string}[]=[]){
  const builtins=['Privacy160','Privacy160-normal','Privacy160-native-info','Privacy160-normal-metadata'].map(name=>({
    name,file:resolve(__dirname,'../runtime',name,'chrome.exe'),expected:supportedVersion
  }));
  const entries=[...builtins,...packages];
  const versions=await fileVersions(entries.map(entry=>entry.file));
  return entries.map(({name,file,expected},i)=>({name,present:existsSync(file),version:versions[i],recognized:versions[i]===expected}));
}
const canonical = (path: string) => resolve(path).toLowerCase();
type Assets = Awaited<ReturnType<typeof serveInspector>>;
type Running = {requested:IdentitySettings; graphicsAtStartup:ResolvedGraphicsPreset; regionCountry?:string; regionPosition?:{latitude:number;longitude:number;accuracy:number|null}; mode:'normal'|'laboratory'; native?:NormalBrowser; localInspector?:Awaited<ReturnType<typeof serveNormalInspector>>; state: EngineState; ready: Promise<void>; context?: BrowserContext; assets?: Assets;
  lock?:SessionLock; rememberTabs?:()=>void; stopTrackingTabs?:()=>void; inspector?: Page; version?: string; closing?: Promise<void>; bridge?:ProfileBridge };

export class ExternalEngine {
  private readonly launchedExecutable=new WeakMap<BrowserContext,string>();
  private versionFile?:{stamp:string;version:Promise<string|null>};
  private async checkStorage(id:string, identity:IdentitySettings) {
    const file=await stat(executable,{bigint:true});
    const stamp=[file.ino,file.size,file.mtimeNs].join('/');
    if(this.versionFile?.stamp!==stamp)this.versionFile={stamp,version:installedPrivacyVersion()};
    const probe=this.versionFile;
    const version=await probe.version;
    if(!version){
      if(this.versionFile===probe)this.versionFile=undefined;
      throw Error('Versão: não foi possível confirmar uma versão compatível do executável de laboratório.');
    }
    if(identity.mode==='manual' && identity.pinnedVersion && identity.pinnedVersion!==version)
      throw Error('O perfil exige Chromium '+identity.pinnedVersion+'. Versão instalada: '+version+'.');
    let previous:string|undefined;
    try{previous=(await readFile(join(this.folder(id),'Last Version'),'utf8')).trim();}
    catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw Error('Versão: falha ao verificar Last Version.');}
    this.store.checkEngine(id,'privacy160',version,previous);
    return version;
  }
  private running = new Map<string, Running>();
  private errors = new Map<string, string>();
  private probes = new Set<Promise<unknown>>();
  private stopping = false;
  constructor(private store: ProfileStore, private changed: () => void,private proxyStatus:(id:string,message?:string)=>void) {}
  folder(id: string) { return join(app.getPath('userData'), 'chromium160-profiles', profileId(id)); }
  ensureIdle(id:string){return ensureIdle(executable,this.folder(id));}
  active(id: string) { return this.running.has(id); }
  view(id: string) {
    const entry = this.running.get(id), problem = this.errors.get(id);
    return { state: entry?.state ?? (problem ? 'error' as const : 'closed' as const),
      open: !!entry, graphicsAtStartup:entry?.graphicsAtStartup, launchMode:entry?.mode, regionCountry:entry?.regionCountry, engineVersion: entry?.version, problem };
  }
  clearError(id: string) { this.errors.delete(id); }
  private async bridge(id:string,saved=this.store.readProxy(id),report=true){
    const identity=id?this.store.identity(id).requested:undefined;
    const dns=identity?.mode==='manual'?identity.dns:undefined;
    if(!saved || (!saved.secret && !dns))return;
    const creds=saved.secret?await unseal(saved.secret):undefined;
    return profileProxyBridge(endpointOf(saved.endpoint),creds,message=>{if(report)this.proxyStatus(id,message);},dns);
  }
  private route(id: string, bypass?: string,bridge?:ProfileBridge,saved=this.store.readProxy(id)) {
    if (!saved) return ['--no-proxy-server'];
    if (saved.secret && !bridge) throw new Error(proxyErrors.local);
    const { scheme, host, port } = bridge?{scheme:'socks5',host:'127.0.0.1',port:bridge.port}:endpointOf(saved.endpoint);
    return ['--proxy-server=' + scheme + '://' + host + ':' + port,
      '--proxy-bypass-list=<-loopback>' + (bypass ? ';' + bypass : '')];
  }
  private launchOptions(folder: string, route: string[], identity: IdentitySettings, purpose: 'navigation'|'utility' = 'navigation') {
    const profileSettings = identity.mode === 'manual' ? identity : undefined;
    // Utility processes keep Chromium's native language defaults when initializing Preferences.
    const manual = purpose === 'navigation' ? profileSettings : undefined;
    const proxiedRoute=route.some(arg=>arg.startsWith('--proxy-server='));
    if(manual)assertRouteCompatible(manual,proxiedRoute);
    const rtc = nativeRtcPolicy(manual?.webRTC??'inherit',proxiedRoute);
    const rtcArgs = rtc !== 'inherit' ? ['--webrtc-ip-handling-policy=' + rtc] : [];
    const limits = hardwareLimits(manual?.hardware);
    const hardwareArgs = manual?.hardware
      ? ['--gp-private-hardware=' + (limits.cpu ?? 'auto') + ',' + (limits.memory ?? 'auto')] : [];
    const langs = manual?.languages ?? [];
    const display = manual?.display;
    const windowArgs: string[] = [];
    if (display?.size) windowArgs.push('--window-size='+display.size.replace('x',','));
    if (display?.scale) windowArgs.push('--force-device-scale-factor='+display.scale);
    if (display?.screen === 'workArea') windowArgs.push('--use-screen-work-area');
    let uiLocale: string | undefined = manual?.uiLanguage;
    if(langs.length && !uiLocale && manual?.ipRegion?.proxyLocale){
      const tag=new Intl.Locale(langs[0]);
      const candidates=[tag.baseName,...(tag.script?[tag.language+'-'+tag.script]:[]),tag.language];
      uiLocale=candidates.find(name=>existsSync(join(dirname(executable),'locales',name+'.pak')));
      if(!uiLocale)throw Error('Identidade regional: o idioma da interface não está instalado. Escolha um idioma da interface no editor.');
    }
    const nativeList = langs.length ? ['--lang=' + (uiLocale ?? langs[0]), '--accept-lang=' + langs.join(',')] : [];
    const restrictions = profileSettings?.restrictions ?? [];
    const apiArgs: string[] = [];
    if (restrictions.includes('canvasReadback')) apiArgs.push('--gp-block-canvas-readback');
    if (restrictions.includes('webgl2')) apiArgs.push('--disable-webgl2');
    const disabledFeatures = [];
    if (restrictions.includes('webgpu')) disabledFeatures.push('WebGPUService');
    if (manual?.fullUserAgent) disabledFeatures.push('ReduceUserAgentMinorVersion');
    if (disabledFeatures.length) apiArgs.push('--disable-features='+disabledFeatures.join(','));
    const noise = profileSettings?.noise ?? [];
    const canvas = noise.includes('canvas'), gl = noise.includes('webglExport');
    // The renderer already receives this legacy switch. Only these three fixed
    // policy names are recognized by the lab binary.
    if (canvas || gl) apiArgs.push('--gp-canvas-noise-seed=' + (canvas && gl ? 'both-v1' : canvas ? 'ordered-v1' : 'webgl-export-v1'));
    const features = ['WebRtcHideLocalIpsWithMdns'];
    // Keep native Range geometry for selection handles, composition and editing.
    if(manual?.webRTC==='blocked') features.push('Privacy160BlockPeerConnections');
    const fineFeatures = {canvas:'Privacy160FineCanvas',audio:'Privacy160FineAudio',webglExport:'Privacy160FineWebGL'};
    for (const key of profileSettings?.fineNoise ?? []) features.push(fineFeatures[key]);
    if (profileSettings?.canvasStep) features.push('Privacy160FineCanvas:step/'+profileSettings.canvasStep);
    if (profileSettings?.audioBits) features.push('Privacy160FineAudio:bits/'+profileSettings.audioBits);
    if (manual?.virtualCameras) apiArgs.push('--use-fake-device-for-media-stream=device-count='+manual.virtualCameras);
    if (manual?.virtualAudio) {
      apiArgs.push('--privacy160-test-audio-inputs='+manual.virtualAudio.inputs,
                   '--privacy160-test-audio-outputs='+manual.virtualAudio.outputs);
    }
    if (manual?.fallbackEncoding) features.push('Privacy160ExplicitFallbackEncoding');
    if(manual?.nativeWebglInfo)features.push('Privacy160NativeWebGLInfo');
    const labels=profileSettings?.graphics==='compatible'?genericGraphicsLabels:profileSettings?.webglLabels;
    if(labels){
      const params=labelKeys.map(key=>key+'/'+Buffer.from(labels[key],'ascii').toString('hex'));
      features.push('Privacy160DeclaredWebGL:'+params.join('/'));
    }else if(profileSettings?.maskWebgl)features.push('Privacy160MaskWebGLMetadata');
    if(manual?.individualNoise){
      for(const surface of manual.individualNoise){
        const feature=surface==='canvas'?'Privacy160CanvasPattern':'Privacy160AudioPattern';
        features.push(feature+':key/'+profilePattern(basename(folder),surface));
      }
    }
    if (noise.includes('audio')) features.push('Privacy160OfflineDither');
    if (restrictions.includes('webgl2')) features.push('Privacy160DisableOffscreenWebGL2');
    if (restrictions.includes('offlineAudio')) features.push('GpBlockOfflineAudioRendering');
    if (manual?.graphics === 'reduced' || profileSettings?.graphics === 'compatible') features.push('Privacy160ReduceGraphicsInfo');
    if (manual?.fonts === 'reduced') features.push('Privacy160ReduceLocalFonts'+(manual.extraFonts?.length ? ':extras/'+fontMask(manual.extraFonts) : ''));
    const featureArgs = features.length ? ['--enable-features='+features.join(',')] : [];
    const env = { ...process.env };
    for (const key of Object.keys(env)) if (/^(?:GP_|CHROME_|CHROMIUM_)/i.test(key)) delete env[key];
    const sibling=resolve(__dirname,'../runtime/Privacy160-native-info/chrome.exe');
    const binary=manual?.nativeWebglInfo && existsSync(sibling)?sibling:executable;
    const args=['--user-data-dir=' + folder, '--no-first-run',
        '--no-default-browser-check', '--disable-sync', '--disable-background-networking', '--disable-component-update',
        ...route, ...(manual?.launchFlags?.filter(arg=>arg!=='--restore-last-session') ?? []), ...rtcArgs, ...nativeList, ...hardwareArgs, ...windowArgs, ...apiArgs, ...featureArgs];
    return {args,binary,env,manual,display,langs};
  }
  private async launch(folder:string,route:string[],identity:IdentitySettings,purpose:'navigation'|'utility'='navigation'){
    const {args,binary,env,manual,display,langs}=this.launchOptions(folder,route,identity,purpose);
    const useCorrected=purpose==='navigation' && binary===executable && existsSync(join(dirname(binary),'../Privacy160-normal/normal-layout-region.json'));
    const realReadback=purpose==='navigation' && manual?.nativeWebglInfo && manual.noise?.includes('webglExport');
    const checkedBinary=realpathSync.native(realReadback?await normalLayoutBinary(executable,true,true):useCorrected?await normalLayoutBinary(binary,!!manual?.noise?.includes('webglExport')):binary);
    const context=await chromium.launchPersistentContext(folder,{executablePath:checkedBinary,chromiumSandbox:true,ignoreDefaultArgs:true,
      args:[...args,'--remote-debugging-pipe','about:blank'],env,headless:false,viewport: display?.layout ? dimensions(display.layout.viewport) : null, timeout: 20000,
      ...(display?.layout ? {screen:dimensions(display.layout.screen),deviceScaleFactor:display.scale??1} : {}),
      ...(manual?.launchFlags?.includes('--force-dark-mode') ? {colorScheme:null} : {}),
      ...(manual?.launchFlags?.includes('--force-prefers-reduced-motion') ? {reducedMotion:null} : {}),
      locale: langs.length === 1 ? langs[0] : undefined, timezoneId: manual?.referenceTimeZone ?? undefined,
      handleSIGINT: false, handleSIGHUP: false, handleSIGTERM: false });
    this.launchedExecutable.set(context,canonical(checkedBinary));
    return context;
  }
  private async restoredTabs(id:string):Promise<string[]> {
    const sealed=this.store.savedTabs(id);
    if(!sealed)return [];
    try {
      const saved=JSON.parse((await safeStorage.decryptStringAsync(sealed)).result);
      if(saved.id!==id || !Array.isArray(saved.urls) || !saved.urls.every((url:unknown)=>httpsAddress(url)))throw Error();
      return saved.urls;
    } catch {throw Error('Abas: não foi possível ler os endereços protegidos deste perfil.');}
  }

  private async initializeNativeLanguages(folder: string, route: string[], identity: IdentitySettings) {
    const prefs = join(folder,'Default','Preferences');
    async function hasBaseline() {
      try { return !!JSON.parse(await readFile(prefs,'utf8')).intl?.selected_languages; }
      catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false; throw e; }
    }
    if (await hasBaseline()) return;
    // Let Chromium initialize its original selected_languages before a command-line override.
    const bootstrap = await this.launch(folder, [...route,'--headless=new'], identity, 'utility');
    try { await this.verify(bootstrap.pages()[0] ?? await bootstrap.newPage(), folder); }
    finally { await bootstrap.close(); }
    if (!await hasBaseline()) throw new Error('Identidade regional: não foi possível preservar os idiomas automáticos.');
  }
  private async verify(page: Page, folder: string) {
    await page.goto('chrome://version/');
    const info = await page.evaluate(() => ['executable_path','profile_path','version'].map(id =>
      document.getElementById(id)?.textContent?.trim() ?? ''));
    const version = info[2].match(/^160\.0\.8176\.0\b/)?.[0];
    if (!version || canonical(info[0]) !== this.launchedExecutable.get(page.context()) || canonical(dirname(info[1])) !== canonical(folder))
      throw new Error('Executável, versão ou diretório do Chromium 160 divergente.');
    return {version,executable:info[0]};
  }
  async open(profile: Profile, mode:Running['mode'],routeAlreadySelected=false) {
    if (this.stopping) throw new Error('Gerenciador encerrando.');
    if (this.active(profile.id)) throw new Error('Este perfil já está em uso.');
    this.errors.delete(profile.id);
    const requested = this.store.identity(profile.id).requested;
    const entry: Running = { mode, requested, graphicsAtStartup: resolveGraphicsPreset(requested.graphicsPreset),
      state: 'starting', ready: Promise.resolve() };
    this.running.set(profile.id, entry);
    entry.ready = mode==='normal'?this.startNormal(profile,entry,routeAlreadySelected):this.start(profile, entry);
    this.changed();
    return entry.ready;
  }
  private async regionFromRoute(id:string,identity:Extract<IdentitySettings,{mode:'manual'}>,bridge?:ProfileBridge) {
    const folder=await mkdtemp(join(tmpdir(),'meu-navegador-regiao-'));
    let context:BrowserContext|undefined;
    try {
      context=await this.launch(folder,[...this.route(id,undefined,bridge),'--headless=new'],identity,'utility');
      await bridge?.attach(context);
      const page=context.pages()[0]??await context.newPage();
      await this.verify(page,folder);
      await applyDns(page,folder,identity.dns);
      const policy=identity.ipRegion!;
      return await readIpRegion(page,{...policy,zone:policy.zone || (!!policy.proxyLocale && !identity.referenceTimeZone)},identity.languages[0]);
    } catch (error) {
      if(bridge?.error)throw Error(bridge.error);
      if(error instanceof Error && error.message.startsWith('Identidade regional:'))throw error;
      throw Error('Identidade regional: o observador HTTPS da rota não confirmou os campos solicitados.');
    }
    finally {
      try{await context?.close();}finally{await rm(folder,{recursive:true,force:true,maxRetries:4});}
    }
  }

  private async startNormal(profile:Profile,entry:Running,routeAlreadySelected:boolean){
    const id=profile.id,folder=this.folder(id),identity=entry.requested;
    let released=false;
    const release=()=>{
      if(released)return;
      released=true;
      entry.localInspector?.close();
      entry.bridge?.stop();
      void entry.lock?.release();
      if(this.running.get(id)===entry)this.running.delete(id);
      this.changed();
    };
    try{
      await checkNormalPolicies(identity,this.store.media(id),folder,this.store.startupRoute(id));
      assertRouteCompatible(identity,!!this.store.readProxy(id));
      if(this.store.sharedLock(id))entry.lock=await acquireSessionLock(id,()=>{
        this.errors.set(id,'Bloqueio compartilhado: conexão interrompida.');
        void this.close(id).catch(()=>log('shared-lock-close-failed'));
      });
      await this.ensureIdle(id);
      const version=await this.checkStorage(id,entry.requested);
      await mkdir(folder,{recursive:true});
      if(!routeAlreadySelected)await this.selectStartupRoute(id);
      const rtcProxy=this.store.readProxy(id);
      const rtcRoute=!rtcProxy?'direct' as const:['127.0.0.1','::1','[::1]'].includes(endpointOf(rtcProxy.endpoint).host)?'local-proxy' as const:'remote-proxy' as const;
      const diagnostics={rtcRoute,rtcRequested:identity.mode==='manual'?identity.webRTC:'inherit',
          engine:'privacy160' as const,executable:'Privacy160',fullUserAgent:identity.mode==='manual' && !!identity.fullUserAgent,
          metadata:identity.mode!=='manual'?'Nativa':identity.nativeWebglInfo?'Real':identity.graphics==='compatible'?'Proteção compatível':identity.webglLabels?'Rótulos declarados':identity.maskWebgl?'Proteção estrita':'Nativa',
          labels:identity.mode==='manual'?(identity.graphics==='compatible'?genericGraphicsLabels:identity.webglLabels):undefined,
          rtc:identity.mode==='manual' && identity.webRTC==='blocked'?'Desativado':nativeRtcPolicy(identity.mode==='manual'?identity.webRTC:'inherit',!!this.store.identity(id).proxied)
        };
      let startupProbe:NormalBrowser|undefined;
      entry.localInspector=await serveNormalInspector(id,()=>(startupProbe??entry.native)?.networkOwners()??Promise.resolve([]),()=>entry.regionCountry,version,entry.graphicsAtStartup,identity.localWebgl,
        identity.mode==='manual' && identity.restrictions?.includes('webgpu')?'Block':identity.mode==='manual' && identity.graphics?'Reduzido':'Real',()=>entry.regionPosition,diagnostics);
      entry.bridge=await this.bridge(id);
      const route=this.route(id,entry.localInspector.authority,entry.bridge);
      const requested=identity.mode==='manual'?identity:undefined;
      const regionPolicy=requested?.ipRegion;
      let effective=identity;
      if(requested && regionPolicy){
        const saved=this.store.readProxy(id);
        const geo=await normalRegion({...regionPolicy,zone:!requested.referenceTimeZone && (regionPolicy.zone || !!regionPolicy.proxyLocale)},
          requested.languages[0],saved?endpointOf(saved.endpoint):undefined,saved?.secret?await unseal(saved.secret):undefined,requested.dns);
        entry.regionCountry=geo.country;
        entry.regionPosition=geo.estimate;
        effective={...requested,languages:requested.languages.length?requested.languages:(geo.locale?[geo.locale]:[]),
          referenceTimeZone:requested.referenceTimeZone??geo.zone??null};
      }
      validateRegionalLocale(effective);
      const {args,binary:standard,env,manual}=this.launchOptions(folder,route,effective);
      const layout=manual?.display?.layout,lang=manual?.languages[0],zone=manual?.referenceTimeZone;
      const useLabRuntime=standard===executable && existsSync(join(dirname(standard),'../Privacy160-normal/normal-layout-region.json'));
      const binary=manual?.nativeWebglInfo?await normalLayoutBinary(executable,!!manual.noise?.includes('webglExport'),true):
        layout||lang||zone||useLabRuntime?await normalLayoutBinary(standard,!!manual?.noise?.includes('webglExport')):standard;
      diagnostics.executable=binary;
      const media=this.store.media(id);
      const blocks=[...(media.camera==='block'?['VideoCapture','blocked']:[]),...(media.microphone==='block'?['AudioCapture','blocked']:[])];
      if(blocks.length)args.push('--force-fieldtrials=PermissionsKillSwitch/Profile/','--force-fieldtrial-params=PermissionsKillSwitch.Profile:'+blocks.join('/'));
      const features=[];
      if(zone)args.push('--gp-utc='+zone);
      if(lang)features.push('Privacy160ContentLocale:name/'+lang);
      if(layout){
        const screen=dimensions(layout.screen),view=dimensions(layout.viewport);
        features.push('Privacy160DesktopLayout:width/'+screen.width+'/height/'+screen.height+'/viewWidth/'+view.width+'/viewHeight/'+view.height);
        args.push('--window-size='+view.width+','+(view.height+100));
      }
      if(features.length){
        const index=args.findIndex(arg=>arg.startsWith('--enable-features='));
        if(index>=0)args[index]+=','+features.join(',');else args.push('--enable-features='+features.join(','));
      }
      await normalNetworkPreferences(folder,manual?.dns,manual?.geolocation,manual?.fallbackEncoding,manual?.locationOrigins);
      await normalLanguages(folder,!!lang);
      await normalFont(folder,manual?.sansFamily);
      await applyScriptFonts(folder,!!manual?.scriptFonts);
      if(manual?.titleFromProfile)args.push('--window-name='+profile.name);
      const restore=manual?.launchFlags?.includes('--restore-last-session');
      const marker=join(folder,'privacy160-normal-tabs');
      let urls=[profile.home||'about:blank',...(manual?.startupPages??[])];
      if(restore){
        const sets=await Promise.all(['Sessions','Sessions_Encrypted'].map(name=>
          readdir(join(folder,'Default',name)).catch((err:NodeJS.ErrnoException)=>{
            if(err.code!=='ENOENT')throw err;return [];
          })));
        const sessions=sets.flat();
        const saved=existsSync(marker)?[]:await this.restoredTabs(id);
        if(saved.length)urls=saved;
        else if(sessions.some(name=>/^Session_\d+$/.test(name))){args.push('--restore-last-session');urls=[];}
      }
      if(entry.lock?.lost)throw Error('Bloqueio compartilhado: conexão interrompida.');
      // Chrome restores native sessions before loading command-line URLs. Check the
      // same verified binary separately so a verification tab cannot replace them.
      const webgl2Blocked=!!manual?.restrictions?.includes('webgl2');
      if(!urls.length && manual && (manual.nativeWebglInfo || manual.webRTC==='blocked')){
        const temp=await mkdtemp(join(tmpdir(),'mn-webgl-startup-'));
        try{
          const probeGate=entry.localInspector.verifyBeforeNavigation('about:blank',!!manual.fullUserAgent,!!manual.nativeWebglInfo,webgl2Blocked);
          const probeFlags=args.filter(a=>a.startsWith('--') && !a.startsWith('--user-data-dir=') &&
            !a.startsWith('--proxy-') && a!=='--no-proxy-server' && a!=='--restore-last-session');
          startupProbe=normalBrowser(binary,[...probeFlags,'--user-data-dir='+temp,'--proxy-server=http://127.0.0.1:1',
            '--proxy-bypass-list=127.0.0.1',probeGate.url],env,()=>{});
          await startupProbe.ready(true);
          if(!await probeGate.completed)throw Error('Abertura normal: a verificação das políticas antes da restauração falhou.');
        }finally{
          await startupProbe?.close();startupProbe=undefined;
          await rm(temp,{recursive:true,force:true,maxRetries:4});
        }
        if(entry.closing || this.running.get(id)!==entry)throw Error('Janela fechada durante a inicialização.');
      }
      const gate=urls.length && manual && (manual.requireNativeIdentity || manual.nativeWebglInfo || manual.webRTC==='blocked')?
        entry.localInspector.verifyBeforeNavigation(urls[0],!!manual.fullUserAgent,!!manual.nativeWebglInfo,webgl2Blocked):undefined;
      const native=entry.native=normalBrowser(binary,[...args,...(gate?[gate.url]:urls)],env,release);
      entry.bridge?.attachNative(native.networkOwners);
      await native.ready(!!gate);
      if(gate && !await gate.completed)throw Error('Abertura normal: o navegador não confirmou as políticas solicitadas na página de verificação.');
      if(entry.closing || this.running.get(id)!==entry)throw Error('Janela fechada durante a inicialização.');
      if(gate && urls.length>1)await native.openVerifiedPages(urls.slice(1));
      if(restore)await writeFile(marker,'1',{encoding:'utf8'});
      entry.version=version;
      if(entry.state==='starting')entry.state='open';
      this.changed();
    }catch(error){
      const message=error instanceof Error && /^(Abertura normal:|Bloqueio compartilhado:|Versão:|Abas:|O perfil exige|WebRTC:|Identidade regional:|Localização:|Configure um proxy|Proxy:)/.test(error.message)
        ? error.message:error instanceof Error && Object.values(proxyErrors).some(s=>s===error.message)?error.message:'Abertura normal: não foi possível confirmar a janela do perfil no Windows.';
      this.errors.set(id,message);
      try{await entry.native?.close();}catch{
        entry.state='open';this.changed();throw Error(message+' Feche a janela pelo Windows.');
      }
      release();throw Error(message);
    }
  }
  async normalInspector(id:string){
    const entry=this.running.get(id);
    if(entry?.mode!=='normal' || entry.state!=='open' || !entry.localInspector)throw Error('Abra primeiro o perfil no modo normal.');
    return entry.localInspector.url;
  }

  private async start(profile: Profile, entry: Running) {
    const id = profile.id;
    try {
      if(this.store.sharedLock(id)){
        entry.lock=await acquireSessionLock(id,()=>{
          this.errors.set(id,'Bloqueio compartilhado: conexão interrompida.');
          void entry.context?.close().catch(()=>log('shared-lock-close-failed'));
        });
      }
      await this.ensureIdle(id);
      await this.checkStorage(id,entry.requested);
      assertRouteCompatible(entry.requested,!!this.store.readProxy(id));
      await this.selectStartupRoute(id);
      entry.bridge=await this.bridge(id);
      const meta: ExternalMeasurement = { engine:'privacy160', profileId:id, version:'',
        previousReadback:this.store.previousReadback(id), source:'inspector-loopback', requested:entry.requested, graphicsAtStartup:entry.graphicsAtStartup, observedLanguage:null, observedRTC:null };
      validateRegionalLocale(meta.requested);
      const assets = entry.assets = await serveInspector(meta);
      const folder = this.folder(id);
      await normalNetworkPreferences(folder);
      await normalLanguages(folder,false);
      await normalFont(folder,undefined,true);
      await applyScriptFonts(folder,entry.requested.mode==='manual' && !!entry.requested.scriptFonts);
      await mkdir(folder, { recursive: true });
      const route = this.route(id, assets.authority,entry.bridge);
      const region=meta.requested.mode==='manual' && meta.requested.ipRegion ?
        await this.regionFromRoute(id,meta.requested,entry.bridge) : undefined;
      const effective=region && meta.requested.mode==='manual' ? {...meta.requested,
        languages:meta.requested.languages.length || !region.locale ? meta.requested.languages : [region.locale],
        referenceTimeZone:region.zone??meta.requested.referenceTimeZone} : meta.requested;
      if(effective.mode==='manual' && effective.languages.length)
        await this.initializeNativeLanguages(folder, route, effective);
      if(region && meta.requested.mode==='manual' && meta.requested.ipRegion) meta.ipRegion={
        observer:new URL(meta.requested.ipRegion.endpoint).origin,zone:region.zone??null,position:!!region.position,at:new Date().toISOString(),
        ...(region.locale && effective.mode==='manual'?{language:effective.languages[0]}:{})};
      await unlink(join(folder,'privacy160-normal-tabs')).catch((err:NodeJS.ErrnoException)=>{if(err.code!=='ENOENT')throw err;});
      const context = entry.context = await this.launch(folder, meta.requested.mode==='manual' && meta.requested.titleFromProfile ? [...route,'--window-name='+profile.name] : route, effective);
      if(entry.lock?.lost)throw Error('Bloqueio compartilhado: conexão interrompida.');
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        entry.stopTrackingTabs?.();
        void entry.lock?.release();
        entry.bridge?.stop();
        assets.close();
        if (entry.state !== 'starting' && this.running.get(id) === entry) this.running.delete(id);
        this.changed();
      };
      context.once('close', release);
      context.browser()!.once('disconnected', release);
      const webgl = entry.requested.mode === 'manual' ? entry.requested.localWebgl : undefined;
      if (
        webgl?.mode === 'mask' &&
        webgl.vendor &&
        webgl.renderer &&
        webgl.unmaskedVendor &&
        webgl.unmaskedRenderer
      ) {
        const cfg = {
          vendor: webgl.vendor,
          renderer: webgl.renderer,
          unmaskedVendor: webgl.unmaskedVendor,
          unmaskedRenderer: webgl.unmaskedRenderer,
        };
        await context.addInitScript((config) => {
          const VENDOR = 0x1f00;
          const RENDERER = 0x1f01;
          const UNMASKED_VENDOR_WEBGL = 0x9245;
          const UNMASKED_RENDERER_WEBGL = 0x9246;
          function patch(proto: unknown) {
            const target = proto as { getParameter?: (...args: any[]) => any; __webglPatched?: boolean } | undefined;
            if (!target || typeof target.getParameter !== 'function' || target.__webglPatched) return;
            const orig = target.getParameter;
            const fn = function (this: unknown, pname: number) {
              if (pname === UNMASKED_VENDOR_WEBGL) return config.unmaskedVendor;
              if (pname === UNMASKED_RENDERER_WEBGL) return config.unmaskedRenderer;
              if (pname === VENDOR) return config.vendor;
              if (pname === RENDERER) return config.renderer;
              return orig.apply(this, arguments as unknown as []);
            } as ((...args: any[]) => any) & { __webglPatched?: boolean };
            fn.__webglPatched = true;
            Object.defineProperty(target, 'getParameter', {
              value: fn,
              configurable: true,
              writable: true,
            });
          }
          patch(window.WebGLRenderingContext && window.WebGLRenderingContext.prototype);
          patch(window.WebGL2RenderingContext && window.WebGL2RenderingContext.prototype);
        }, cfg);
      }
      // Persistent user windows use Chromium's download location and native save dialog.
      const browserSession = await context.browser()!.newBrowserCDPSession();
      try { await browserSession.send('Browser.setDownloadBehavior', { behavior: 'default' }); }
      finally { await browserSession.detach(); }
      const geoPermission = meta.requested.mode === 'manual' ? meta.requested.geolocation : undefined;
      // Ask uses Chromium's per-site decision, including any saved consent.
      if (geoPermission === 'allow' || geoPermission === 'block') {
        const controller = await context.browser()!.newBrowserCDPSession();
        const origins=geoPermission==='allow' && meta.requested.mode==='manual'?meta.requested.locationOrigins:undefined;
        for(const origin of origins??[undefined])await controller.send('Browser.setPermission', {permission:{name:'geolocation'},origin,
          setting:geoPermission === 'allow' ? 'granted' : 'denied'});
      }
      if(meta.requested.mode==="manual" && meta.requested.ipRegion?.location && region?.position) await context.setGeolocation(region.position);
      const media=this.store.media(id);
      await applyMedia(context,media);
      meta.media=media;
      await entry.bridge?.attach(context);
      // A background process may outlive its last native window. Release only this profile.
      const observe = (page: Page) => page.once('close', () => {
        if (entry.state === 'open' && context.pages().length === 0)
          void this.close(id).catch(() => {});
      });
      context.on('page', observe);
      context.pages().forEach(observe);
      const tab = context.pages().find(p=>p.url()==='about:blank') ?? await context.newPage();
      // The startup checks need a regular WebUI target. Give them a minimized
      // window in this exact profile, never the user's tab or its Back history.
      const marker='about:blank#startup-'+randomUUID();
      const controller=await context.browser()!.newBrowserCDPSession();
      let page:Page;
      try {
        [page]=await Promise.all([
          context.waitForEvent('page',{timeout:8000,predicate:async candidate=>{
            try {await candidate.waitForURL(marker,{timeout:4000});return true;}catch{return false;}
          }}),
          controller.send('Target.createTarget',{url:marker,newWindow:true,windowState:'minimized',background:true})
        ]);
      } finally {await controller.detach();}
      const verified = await this.verify(page,folder);
      // A standard installation can carry the patch in-place. Verify an
      // older in-place runtime before opening any site with this opt-in.
      if(effective.mode==='manual' && effective.nativeWebglInfo && canonical(verified.executable)===canonical(executable)){
        const available=await page.evaluate(()=>{
          const gl=document.createElement('canvas').getContext('webgl');
          const extension=gl?.getExtension('WEBGL_debug_renderer_info');
          gl?.getExtension('WEBGL_lose_context')?.loseContext();
          return !!extension;
        });
        if(!available)throw Error('Identidade nativa: identificação real de WebGL indisponível neste motor ou adaptador.');
      }

      if(effective.mode==='manual' && effective.pinnedVersion && effective.pinnedVersion!==verified.version)
        throw Error('O perfil exige Chromium '+effective.pinnedVersion+'. Versão executada: '+verified.version+'.');
      entry.version = meta.version = verified.version;
      meta.runtime = {profileId:id,engine:'privacy160',...verified,
        source:'chrome://version do processo do perfil (executável, versão e diretório conferidos)'};
      const startup = await page.evaluate(() => {
        const line = document.getElementById('command_line')?.textContent;
        if (!line) throw new Error('Fontes: argumentos do motor indisponíveis.');
        const switches=new Set(line.split(/\s+/).map(arg=>arg.split('=')[0]));
        return {fonts:/(?:^|\s)--enable-features=([^\s"]+)/.exec(line)?.[1].split(',').some(f=>f.split(':')[0]==='Privacy160ReduceLocalFonts') ?? false,
          control:{pipe:switches.has('--remote-debugging-pipe'),tcp:switches.has('--remote-debugging-port'),
            headless:switches.has('--headless'),enableAutomation:switches.has('--enable-automation'),webdriver:navigator.webdriver}};
      });
      meta.launchControl=startup.control;
      const enabled=startup.fonts;
      meta.noiseAtStartup = await page.evaluate(() => {
        const line = document.getElementById('command_line')?.textContent ?? '';
        const policy = /(?:^|\s)--gp-canvas-noise-seed=([^\s"]+)/.exec(line)?.[1];
        const features = /(?:^|\s)--enable-features=([^\s"]+)/.exec(line)?.[1].split(',') ?? [];
        return {canvas:policy === 'ordered-v1' || policy === 'both-v1',
          audio:features.includes('Privacy160OfflineDither'), webglExport:policy === 'webgl-export-v1' || policy === 'both-v1'};
      });
      meta.fontsAtStartup = enabled ? 'reduced' : 'automatic';
      if (enabled !== (meta.requested.mode === 'manual' && meta.requested.fonts === 'reduced'))
        throw new Error('Fontes: configuração de lançamento divergente.');
      if (enabled) {
        const matches = await page.evaluate(() => {
          const ctx = document.createElement('canvas').getContext('2d');
          if (!ctx) return false;
          const width = (family:string) => {
            ctx.font = '28px "'+family+'", "Courier New", monospace';
            return ctx.measureText('Wi pão 0123').width;
          };
          const fallback = width('Privacy160 Missing Face');
          return width('Arial') !== fallback && width('Comic Sans MS') === fallback;
        });
        if (!matches) throw new Error('Fontes: o motor não confirmou a substituição local esperada.');
        meta.fontsSelectionConfirmed = true;
      }
      const session = await context.newCDPSession(tab);
      try {
        const initial = await session.send('Browser.getWindowForTarget');
        let bounds = initial.bounds;
        const size = meta.requested.mode==='manual' ? meta.requested.display?.size : null;
        if (size) {
          const [width,height]=size.split('x').map(Number);
          if (bounds.windowState && bounds.windowState !== 'normal') {
            await session.send('Browser.setWindowBounds',{windowId:initial.windowId,bounds:{windowState:'normal'}});
            bounds=(await session.send('Browser.getWindowBounds',{windowId:initial.windowId})).bounds;
          }
          if (width!==bounds.width || height!==bounds.height) {
            // A DIP origin between physical pixels expands an enclosing Windows
            // rectangle. Snap locally to the quarter-scale grid before navigation.
            const align=(v:number|undefined)=>v===undefined ? undefined : Math.round(v/4)*4;
            await session.send('Browser.setWindowBounds',{windowId:initial.windowId,
              bounds:{left:align(bounds.left),top:align(bounds.top),width,height}});
            bounds=(await session.send('Browser.getWindowBounds',{windowId:initial.windowId})).bounds;
          }
          if (bounds.width!==width || bounds.height!==height || bounds.windowState!=='normal')
            throw new Error('Tela: o Windows não aplicou o tamanho inicial solicitado.');
        }
        if(meta.requested.mode==='manual' && meta.requested.launchFlags?.includes('--start-maximized') && bounds.windowState!=='maximized'){
          await session.send('Browser.setWindowBounds',{windowId:initial.windowId,bounds:{windowState:'maximized'}});
          bounds=(await session.send('Browser.getWindowBounds',{windowId:initial.windowId})).bounds;
          if(bounds.windowState!=='maximized')throw Error('Tela: a janela não iniciou maximizada.');
        }
        if(effective.mode==='manual' && effective.launchFlags?.includes('--start-fullscreen') && bounds.windowState!=='fullscreen'){
          await session.send('Browser.setWindowBounds',{windowId:initial.windowId,bounds:{windowState:'fullscreen'}});
          bounds=(await session.send('Browser.getWindowBounds',{windowId:initial.windowId})).bounds;
          if(bounds.windowState!=='fullscreen')throw Error('Tela: o Windows não confirmou a abertura em tela cheia.');
        }
        if (bounds.width === undefined || bounds.height === undefined) throw new Error('Janela sem dimensões.');
        const monitor = await tab.evaluate(()=>({scale:devicePixelRatio,screenWidth:screen.width,screenHeight:screen.height,
          availWidth:screen.availWidth,availHeight:screen.availHeight}));
        const layout=effective.mode==='manual' ? effective.display?.layout : undefined;
        if(layout){
          const target=dimensions(layout.screen), viewport=dimensions(layout.viewport);
          const content=await tab.evaluate(()=>({width:innerWidth,height:innerHeight}));
          if(monitor.screenWidth!==target.width || monitor.screenHeight!==target.height ||
              content.width!==viewport.width || content.height!==viewport.height)
            throw Error('Tela: o Chromium não confirmou a tela e o conteúdo para teste de layout.');
        }
        meta.appliedDisplay = {width:bounds.width,height:bounds.height,state:bounds.windowState ?? 'normal',...monitor};
        if (meta.requested.mode === 'manual' && meta.requested.display?.screen === 'workArea' &&
            (monitor.screenHeight !== monitor.availHeight || monitor.screenWidth !== monitor.availWidth))
          throw new Error('Tela: o motor não confirmou a área útil.');
      } finally { await session.detach(); }
      await page.goto('chrome://prefs-internals/');
      const prefs = await page.evaluate(() => {
        const rtc = JSON.parse(document.body.innerText).webrtc;
        return {policy: rtc?.ip_handling_policy?.value, urls: rtc?.ip_handling_url?.value};
      });
      const savedProxy = this.store.readProxy(id);
      meta.rtcRoute = savedProxy ? endpointOf(savedProxy.endpoint).scheme : 'direct';
      meta.observedRTC = typeof prefs.policy === 'string' ? prefs.policy : null;
      const requestedRTC = meta.requested.mode === 'manual' ? meta.requested.webRTC : 'inherit';
      const requiredRTC = nativeRtcPolicy(requestedRTC,!!savedProxy);
      if (!meta.observedRTC || !Array.isArray(prefs.urls) || prefs.urls.length ||
          (requiredRTC !== 'inherit' && meta.observedRTC !== requiredRTC))
        throw new Error('WebRTC: a política efetiva do perfil não pôde ser confirmada.');
      if(requestedRTC==='blocked'){
        await page.goto(new URL('region.json',assets.url).href);
        meta.peerConnectionBlocked=await page.evaluate(()=>{
          try{const pc=new RTCPeerConnection();pc.close();return false;}
          catch(e){return e instanceof DOMException && e.name==='NotAllowedError' && e.message.includes('disabled by profile policy');}
        });
        if(!meta.peerConnectionBlocked)throw Error('WebRTC: o motor não confirmou o bloqueio de conexões.');
      }
      if (effective.mode === 'manual' && (effective.languages.length || effective.referenceTimeZone)) {
        const response=await page.goto(new URL('region.json',assets.url).href);
        if(!response?.ok())throw Error('Identidade regional: verificação local indisponível.');
        verifyRegion(effective, await page.evaluate(observeRegion,sampleInstants), await response.json());
      }
      if (meta.requested.mode === 'manual' && meta.requested.hardware) {
        await page.goto(new URL('region.json',assets.url).href);
        const confirmed = await page.evaluate(({cpu,memory}) => {
          const ram = (navigator as Navigator & {deviceMemory?: number}).deviceMemory;
          return (cpu === null || navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= cpu) &&
            (memory === null || ram !== undefined && ram > 0 && ram <= memory);
        },hardwareLimits(meta.requested.hardware));
        if (!confirmed) throw new Error('Hardware: a leitura inicial excedeu o limite ou estava indisponível.');
      }
      const manual = meta.requested.mode==='manual' ? meta.requested : undefined;
      if(manual?.requireNativeIdentity){
        const url=new URL('agent.json',assets.url).href;
        const response=await page.goto(url);
        if(!response?.ok())throw Error('Identidade nativa: observador local indisponível.');
        const first:HeadersRead=await response.json();
        const js=await page.evaluate(readAgent);
        const later:HeadersRead=await page.evaluate(async url=>{
          const reply=await fetch(url,{cache:'no-store'});
          if(!reply.ok)throw Error('Identidade nativa: segunda leitura indisponível.');
          return reply.json();
        },url);
        const comparison=compareAgent(meta.runtime,js,first,later);
        meta.nativeIdentity=verifyNativeAgent(comparison,!!manual.fullUserAgent);
      }
      if(effective.mode==='manual' && effective.languages.length){
        await page.goto('chrome://settings/');
        if(page.url()!=='chrome://settings/')throw Error('Identidade regional: página de configuração inesperada.');
        meta.uiLocale=await page.evaluate(()=>({language:document.documentElement.lang,title:document.title}));
        if(region?.locale){
          const requested=new Intl.Locale(effective.uiLanguage??effective.languages[0]);
          const actual=new Intl.Locale(meta.uiLocale.language);
          if(actual.language!==requested.language || (actual.region && requested.region && actual.region!==requested.region))
            throw Error('Identidade regional: o idioma da interface não está disponível neste motor.');
        }
        if(effective.uiLanguage && meta.uiLocale.language!==effective.uiLanguage && !(effective.uiLanguage==='en-US' && meta.uiLocale.language==='en'))
          throw Error('Identidade regional: idioma da interface divergente.');
      }
      meta.dns = await applyDns(page,folder,manual?.dns);
      await applyDnt(page,folder,manual?.dnt);
      meta.fallbackEncoding=await applyProfilePreference(page,folder,'intl.charset_default',manual?.fallbackEncoding);
      meta.sansFamily=await applyProfilePreference(page,folder,'webkit.webprefs.fonts.sansserif.Zyyy',manual?.sansFamily);
      meta.cookieControls=await applyProfilePreference(page,folder,'profile.cookie_controls_mode',manual?.blockThirdPartyCookies?1:undefined);
      if(manual?.fallbackEncoding){
        await page.goto(new URL('charset.html',assets.url).href);
        meta.htmlSample=await page.evaluate(()=>({encoding:document.characterSet,text:document.querySelector('p')?.textContent??''}));
        if(meta.htmlSample.encoding!==manual.fallbackEncoding || meta.htmlSample.text!==(manual.fallbackEncoding==='UTF-8'?'�':'é'))
          throw Error('Identidade regional: a decodificação HTML não corresponde à preferência.');
      }
      if(entry.lock?.lost)throw Error('Bloqueio compartilhado: conexão interrompida.');
      if (entry.state === 'closing') throw Error('Janela fechada durante a inicialização.');
      const restore=manual?.launchFlags?.includes('--restore-last-session');
      const previous=restore?await this.restoredTabs(id):[];
      const additional=previous.length?previous.slice(1):manual?.startupPages??[];
      await page.close();
      await tab.goto(previous[0] || profile.home || 'about:blank', {waitUntil:'commit',timeout:15000}).catch(() => {
        // Chromium displays its own connection error page, including proxy failures.
      });
      for (const url of additional) {
        if (this.stopping || this.running.get(id)!==entry || entry.closing) break;
        const tab=await context.newPage();
        await tab.goto(url,{waitUntil:'commit',timeout:15000}).catch(()=>{ /* Keep Chromium's error page. */ });
      }
      if (additional.length && !tab.isClosed()) await tab.bringToFront();
      if (entry.closing || tab.isClosed() || this.running.get(id) !== entry) throw new Error('Janela fechada durante a inicialização.');
      if(restore && entry.state==='starting'){
        const inspectorOrigin=new URL(assets.url).origin;
        let last=JSON.stringify(previous);
        let pendingClose:ReturnType<typeof setTimeout>|undefined;
        const save=()=>{
          if(released || !context.pages().length)return;
          const urls=context.pages().filter(tab=>!tab.isClosed() && tab!==entry.inspector)
            .map(tab=>tab.url()).filter(url=>{
              const target=httpsAddress(url);
              return target && target.origin!==inspectorOrigin;
            });
          const snapshot=JSON.stringify(urls);
          if(snapshot===last)return;
          // Windows DPAPI completes before this event returns. A delayed write
          // cannot resurrect a closed, edited or deleted profile's snapshot.
          const sealed=urls.length?safeStorage.encryptString(JSON.stringify({id,urls})):null;
          this.store.saveTabs(id,sealed);
          last=snapshot;
        };
        const checkpoint=()=>{
          if(entry.state==='closing')return;
          try{save();}catch{log('tab-restore-save-failed');}
        };
        const watch=(tab:Page)=>{
          tab.on('framenavigated',frame=>{if(frame===tab.mainFrame())checkpoint();});
          tab.once('close',()=>{
            if(released || entry.state==='closing')return;
            // Closing the browser fires close on every tab. Only record a
            // removal when a surviving window still owns the remaining tabs.
            clearTimeout(pendingClose);
            pendingClose=setTimeout(checkpoint,250);
          });
        };
        entry.stopTrackingTabs=()=>clearTimeout(pendingClose);
        entry.rememberTabs=save;
        context.on('page',watch);
        context.pages().forEach(watch);
        save();
      }
      if (entry.state === 'starting') entry.state = 'open';
      this.changed();
    } catch (cause) {
      await entry.context?.close().catch(() => {});
      await entry.lock?.release();
      entry.assets?.close();
      entry.bridge?.stop();
      if (this.running.get(id) === entry) this.running.delete(id);
      const knownProxyError=cause instanceof Error && Object.values(proxyErrors).some(message=>message===cause.message);
      const detail = cause instanceof Error && (knownProxyError || /^(Abertura normal:|Identidade nativa:|Bloqueio compartilhado:|Versão:|Abas:|O perfil exige Chromium |Mídia:|Fontes:|WebRTC:|Tela:|Hardware:|Identidade regional:|Proxy autenticado|Executável, versão|Janela fechada)/.test(cause.message))
        ? cause.message : 'Falha ao iniciar o Chromium 160. Verifique o executável, a rota e o diretório do perfil.';
      this.errors.set(id, detail); this.changed(); throw new Error(detail);
    }
  }
  async nativeSettings(profile:Profile,section:'extensions'|'siteData'|'loadExtension'|'refreshExtensions'|'extensionStore'|'location',storeId?:string) {
    if (!this.active(profile.id)) await this.open(profile,'normal');
    const entry=this.running.get(profile.id);
    await entry?.ready;
    if(storeId && !/^[a-p]{32}$/.test(storeId))throw Error('ID da loja inválido.');
    const url=section==='extensions'&&storeId?`chrome://extensions/?id=${storeId}` as const:section==='extensionStore'&&storeId?`https://chromewebstore.google.com/detail/${storeId}` as const:section==='location'?'chrome://settings/content/location':section==='siteData'?'chrome://settings/content/all':section==='extensionStore'?'https://chromewebstore.google.com/':'chrome://extensions/';
    if(entry?.mode==='normal'){
      if(!entry.native || entry.state!=='open')throw Error('Perfil indisponível.');
      await entry.native.openSettings(url);return;
    }
    if(entry?.state!=='open' || !entry.context) throw Error('Perfil indisponível.');
    const existing=entry.context.pages().find(p=>p.url()===url);
    const page=existing??await entry.context.newPage();
    if(!existing) await page.goto(url);
    await page.bringToFront();
    if(section==='refreshExtensions'){
      await page.evaluate(async()=>{
        if(location.href!=='chrome://extensions/')throw Error('Origem inesperada.');
        type Extension={id:string;enabled:boolean;installType:string;type:string};
        const api=(window as unknown as {chrome:{
          management:{getAll():Promise<Extension[]>};
          developerPrivate:{autoUpdate():Promise<void>;reload(id:string,options:{failQuietly:boolean;populateErrorForUnpacked:true}):Promise<unknown>}
        }}).chrome;
        await api.developerPrivate.autoUpdate();
        for(const item of await api.management.getAll()){
          if(item.enabled && item.type==='extension' && item.installType==='development'){
            const error=await api.developerPrivate.reload(item.id,{failQuietly:true,populateErrorForUnpacked:true});
            if(error)throw Error('O Chromium recusou a recarga de uma extensão local.');
          }
        }
      });
    }
    if(section==='loadExtension'){
      if(page.url()!=='chrome://extensions/')throw Error('Página nativa de extensões indisponível.');
      await page.evaluate(async()=>{
        if(location.href!=='chrome://extensions/')throw Error('Origem inesperada.');
        const api=(window as unknown as {chrome:{developerPrivate:{
          getProfileConfiguration():Promise<{inDeveloperMode:boolean}>;
          loadUnpacked(options:{failQuietly:boolean;populateError:boolean}):Promise<unknown>;
        }}}).chrome.developerPrivate;
        if(!(await api.getProfileConfiguration()).inDeveloperMode)
          throw Error('Ative o modo de desenvolvedor na página de extensões deste perfil para carregar uma pasta local.');
        try{
          if(await api.loadUnpacked({failQuietly:true,populateError:true}))throw Error();
        }catch(error){
          if(error instanceof Error && error.message==='File selection was canceled.')return;
          throw Error('O Chromium recusou a extensão local. Verifique o manifesto e as políticas do perfil.');
        }
      });
    }
  }

  async inspect(profile: Profile) {
    if (!this.active(profile.id)) await this.open(profile,'laboratory');
    const entry = this.running.get(profile.id);
    if (!entry) throw new Error('Perfil fechado.');
    await entry.ready;
    if(entry.mode==='normal')throw Error('Feche o perfil normal para abrir o Inspector de laboratório.');
    if (entry.state !== 'open' || !entry.context || !entry.assets) throw new Error('Perfil indisponível.');
    const page = entry.inspector && !entry.inspector.isClosed() ? entry.inspector : await entry.context.newPage();
    if (page !== entry.inspector) {
      const url = entry.assets.url;
      const proxy = this.store.readProxy(profile.id);
      await bindChecker(page,url,()=>this.running.get(profile.id)===entry);
      await bindRtcDiagnostic(page,url,!proxy || ['127.0.0.1','::1','[::1]'].includes(endpointOf(proxy.endpoint).host));
      await page.exposeBinding('inspectorObserved', ({frame}, value: unknown) => {
        if (frame !== page.mainFrame() || frame.url() !== url || this.running.get(profile.id) !== entry) return;
        this.store.recordObservation(profile.id, value); this.changed();
      });
    }
    entry.inspector = page;
    const url=entry.assets.url;
    if (page.url()!==url) await page.goto(url,{waitUntil:'domcontentloaded'});
    await page.bringToFront();
  }
  async close(id: string) {
    const entry = this.running.get(id);
    if (!entry) return;
    if (!entry.closing) {
      entry.state = 'closing'; this.changed();
      entry.closing = entry.ready.catch(() => {}).then(async () => {
        try {await entry.rememberTabs?.();}
        catch(error){
          log('tab-restore-save-failed');
          if(this.stopping)await entry.context?.close();
          throw error;
        }
        await entry.native?.close();
        await entry.context?.close();
        await entry.lock?.release();
        if (this.running.get(id) === entry) this.running.delete(id);
        this.changed();
      }).catch(() => {
          if (this.running.get(id) !== entry) return;
        entry.closing = undefined;
        entry.state = 'open';
        this.changed();
        throw new Error('Não foi possível fechar o perfil.');
      });
    }
    await entry.closing;
  }
  resumeAfterCancelledQuit(){this.stopping=false;}
  async shutdown() {
    this.stopping = true;
    await Promise.allSettled([...this.probes,...[...this.running.keys()].map(id=>this.close(id))]);
    if(this.running.size){
      this.stopping=false;
      throw Error('Há uma janela de perfil aguardando encerramento.');
    }
  }
  async testProxy(id: string, route:'active'|'standby'='active') {
    return this.track(uuid=>this.probe(uuid,route),id);
  }

  async requestRotation(id:string,origin:string) {
    return this.track(async uuid=>{
      const saved=this.store.readProxy(uuid);
      if (!saved) throw Error('Configure o proxy do perfil.');
      const identity=this.store.identity(uuid).requested;
      try {
        const sealed=this.store.rotationToken(uuid);
        const bearer=sealed?(await unseal(sealed)).password:undefined;
        const reply=await postRenewal(origin,endpointOf(saved.endpoint),saved.secret?await unseal(saved.secret):undefined,
          identity.mode==='manual'?identity.dns:undefined,bearer);
        const limited=reply.status===429 || reply.status===503;
        if(limited || (reply.status>=200 && reply.status<300 && reply.retry)){
          const now=Date.now(),retry=reply.retry?.trim();
          let until:number|undefined;
          if(retry && /^\d+$/.test(retry)){
            const deadline=now+Number(retry)*1000;
            if(Number.isSafeInteger(deadline))until=deadline;
          }else if(retry){
            const date=new Date(retry);
            if(date.toUTCString()===retry && Number.isFinite(date.getTime()))until=date.getTime();
          }
          if(limited && until===undefined)until=now+60000;
          if(until!==undefined && until>now)this.store.deferRotation(uuid,origin,until);
          const seconds=until===undefined?null:Math.max(0,Math.ceil((until-now)/1000));
          if(limited)throw Error('O provedor recusou a renovação (HTTP '+reply.status+'). '+(seconds!==null?'Tente após '+seconds+' segundos.':'Aguarde o intervalo indicado pelo provedor.'));
        }
        if(reply.status===401||reply.status===403)throw Error('O provedor recusou a renovação (HTTP '+reply.status+'). Confira a autorização da API.');
        if(reply.status<200 || reply.status>=300) throw Error('O provedor recusou a renovação (HTTP '+reply.status+').');
        return reply.status;
      } catch(error) {
        if(error instanceof Error && (error.message.startsWith('O provedor recusou')||Object.values(proxyErrors).includes(error.message))) throw error;
        throw Error('Renovação sem confirmação. Confira o estado do provedor antes de repetir o pedido.');
      }
    },id);
  }

  async resetMedia(id:string) {
    return this.maintenance(id,async(_ctx,page)=>resetMediaSites(page));
  }

  extensions(id:string,change?:ExtensionChange){
    return this.maintenance(id,async(_ctx,page)=>{
      await page.goto('chrome://extensions/');
      return page.evaluate(async change=>{
        type Item={id:string;name:string;version:string;enabled:boolean;mayDisable:boolean;mayEnable?:boolean;type:string;installType:string;permissions?:string[];hostPermissions?:string[]};
        const api=(window as unknown as {chrome:{management:{
          getAll():Promise<Item[]>;getPermissionWarningsById(id:string):Promise<string[]>;setEnabled(id:string,enabled:boolean):Promise<void>
        };developerPrivate:{getProfileConfiguration():Promise<{inDeveloperMode:boolean}>;
          reload(id:string,options:{failQuietly:boolean;populateErrorForUnpacked:true}):Promise<unknown>}}}).chrome;
        const management=api.management;
        const inventory=async()=>Promise.all((await management.getAll()).filter(item=>item.type==='extension').map(async item=>({
          id:item.id,name:item.name,version:item.version,enabled:item.enabled,
          permissions:item.permissions??[],hostPermissions:item.hostPermissions??[],source:item.installType,
          warnings:await management.getPermissionWarningsById(item.id).catch(()=>null),
          canChange:(item.enabled?item.mayDisable:item.mayEnable===true) && ['normal','development'].includes(item.installType)
        })));
        let rows=await inventory();
        if(change){
          const item=rows.find(row=>row.id===change.id);
          if(!item?.canChange)throw Error('Extensão ausente ou administrada pelo navegador.');
          if('reload' in change){
            if(!item.enabled || item.source!=='development' || !(await api.developerPrivate.getProfileConfiguration()).inDeveloperMode)
              throw Error('A recarga exige uma extensão local ativa e o modo de desenvolvedor autorizado no perfil.');
            if(await api.developerPrivate.reload(item.id,{failQuietly:true,populateErrorForUnpacked:true}))throw Error('O Chromium recusou a atualização local.');
          }else await management.setEnabled(change.id,change.enabled);
          rows=await inventory();
          if(rows.find(row=>row.id===change.id)?.enabled!==('reload' in change || change.enabled))throw Error('O Chromium não confirmou o estado.');
        }
        return rows;
      },change);
    });
  }
  private cookieContext<T>(id:string,live:boolean,run:(ctx:BrowserContext)=>Promise<T>) {
    if (!live) return this.maintenance(id,run);
    const entry=this.running.get(id), ctx=entry?.context;
    if(entry?.state!=='open' || !ctx) throw Error('Abra o perfil em Laboratório para usar os cookies desta sessão.');
    return this.track(()=>run(ctx),id);
  }
  editableCookies(id:string,scope:CookieScope) {
    return this.cookieContext(id,scope!=='persistent',ctx=>editableCookies(ctx,id,scope==='session'?'session':'persistent'));
  }
  changeCookie(id:string,token:string,value:string,scope:CookieScope) {
    return this.cookieContext(id,scope!=='persistent',ctx=>changeCookie(ctx,id,token,value,scope==='session'?'session':'persistent'));
  }
  removeCookie(id:string,token:string,scope:CookieScope){
    return this.cookieContext(id,scope!=='persistent',ctx=>removeCookie(ctx,id,token,scope==='session'?'session':'persistent'));
  }
  archiveCookies(id:string,path:string,action:'export'|'import',scope:CookieScope,format:CookieFormat) {
    return this.cookieContext(id,scope!=='persistent',ctx=>cookieArchive(ctx,id,path,action,scope==='session'?'session':'persistent',format));
  }

  private maintenance<T>(id:string,run:(ctx:BrowserContext,page:Page)=>Promise<T>) {
    return this.track(async uuid=>{
      const folder=this.folder(uuid);
      let ctx:BrowserContext|undefined;
      const lock=this.store.sharedLock(uuid)?await acquireSessionLock(uuid,()=>{
        void ctx?.close().catch(()=>log('shared-lock-close-failed'));
      }):undefined;
      try {
        await this.ensureIdle(uuid);
        const identity = this.store.identity(uuid).requested;
        await this.checkStorage(uuid,identity);
        ctx=await this.launch(folder,['--host-resolver-rules=MAP * ~NOTFOUND','--proxy-server=http://invalid.invalid:9','--proxy-bypass-list=<-loopback>'],
          identity,'utility');
        if(lock?.lost)throw Error('Bloqueio compartilhado: conexão interrompida.');
        const page=ctx.pages()[0]??await ctx.newPage();
        await this.verify(page,folder);
        return await run(ctx,page);
      } finally {try{await ctx?.close();}finally{await lock?.release();}}
    },id);
  }

  private async track<T>(run:(id:string)=>Promise<T>,id:string) {
    if (this.stopping) throw new Error('Gerenciador encerrando.');
    const pending = run(id);
    this.probes.add(pending);
    try { return await pending; } finally { this.probes.delete(pending); }
  }
  private async selectStartupRoute(id:string) {
    const mode=this.store.startupRoute(id);
    if(mode==='manual')return;
    const expired=mode==='hourly' && Date.now()>=(this.store.rotationDeadline(id)??Infinity);
    let target:'active'|'standby'=mode==='alternate' || expired?'standby':'active';
    try {await this.probe(id,target,false);}
    catch(error){
      if(!(error instanceof Error) || (error.message!==proxyErrors.connection && error.message!==proxyErrors.timeout))throw error;
      target=target==='active'?'standby':'active';
      await this.probe(id,target,false);
    }
    if(target==='standby')this.store.updateStandby(id,'switch');
    this.proxyStatus(id);
  }

  testDraftRoute(route:NonNullable<ReturnType<ProfileStore['readProxy']>>,observer:string|null){
    return this.track(id=>this.probe(id,'active',false,{route,observer}),'');
  }
  private async probe(id: string, target:'active'|'standby', report=true,
    draft?:{route:NonNullable<ReturnType<ProfileStore['readProxy']>>;observer:string|null}) {
    const saved=draft?.route??this.store.readProxy(id,target);
    if (!saved) throw new Error('Configure um proxy antes de testar.');
    const url = httpsAddress((draft?draft.observer:this.store.ipObserver(id)) ?? process.env.MEU_NAVEGADOR_IP_ENDPOINT ?? 'https://api64.ipify.org/?format=json');
    if (!url) throw new Error('O observador de IP precisa usar HTTPS.');
    const folder = await mkdtemp(join(tmpdir(), 'meu-navegador-proxy-'));
    let context: BrowserContext | undefined;
    const active=target==='active'?this.running.get(id)?.bridge:undefined;
    let bridge:ProfileBridge|undefined;
    try {
      bridge=active??await this.bridge(id,saved,report && target==='active');
      const route=this.route(id,undefined,bridge,saved);
      context = await this.launch(folder, route, draft?{version:1,mode:'automatic'}:this.store.identity(id).requested, 'utility');
      await bridge?.attach(context);
      const page = context.pages()[0] ?? await context.newPage();
      await this.verify(page, folder);
      await page.context().newCDPSession(page).then(session=>session.send('Emulation.setScriptExecutionDisabled',{value:true}));
      url.searchParams.set('_probe', String(Date.now()));
      await page.route('**/*', r => r.request().url() === url.href && !r.request().redirectedFrom() ? r.continue() : r.abort());
      const start = performance.now();
      const response = await page.goto(url.href,{timeout:12000});
      if(response?.status()===407)throw Error(proxyErrors.auth);
      if (!response?.ok() || response.url() !== url.href) throw new Error();
      const body = await response.text();
      if (body.length > 2048) throw new Error();
      const ip = JSON.parse(body).ip;
      if (typeof ip !== 'string' || !isIP(ip)) throw new Error();
      return {ip,latencyMs:Math.round(performance.now()-start),authentication:bridge?.authenticated?'accepted' as const:'notRequired' as const};
    } catch(e) {
      if(bridge?.error)throw new Error(bridge.error);
      const detail=e instanceof Error?e.message:'';
      if(detail===proxyErrors.auth || /ERR_PROXY_AUTH|ERR_INVALID_AUTH_CREDENTIALS/.test(detail))throw new Error(proxyErrors.auth);
      if(!saved.secret && /net::ERR_(?:PROXY|SOCKS|TUNNEL|NO_SUPPORTED_PROXIES|CONNECTION_CLOSED|CONNECTION_RESET)/.test(detail)){
        const endpoint=endpointOf(saved.endpoint);
        if(endpoint.scheme==='socks5' && await socksRequiresLogin(endpoint))
          throw new Error('O proxy SOCKS5 exige usuário e senha. Cadastre a credencial do perfil.');
      }
      if(/net::ERR_(?:PROXY_CONNECTION_FAILED|SOCKS_CONNECTION_FAILED|TUNNEL_CONNECTION_FAILED|NO_SUPPORTED_PROXIES|CONNECTION_CLOSED|CONNECTION_RESET)\b/.test(detail))throw new Error(proxyErrors.connection);
      if(/ERR_PROXY_CERTIFICATE_INVALID/.test(detail))throw new Error(proxyErrors.cert);
      if(/ERR_CERT_/.test(detail))throw new Error('Falha na consulta pelo proxy: certificado do destino HTTPS inválido.');
      if(/Timeout/.test(detail))throw new Error(proxyErrors.timeout);
      if(detail.startsWith('Proxy autenticado'))throw e;
      throw new Error('Falha na consulta de IP. O observador não devolveu um endereço válido.');
    } finally { try{await context?.close()}finally{if(!active)bridge?.stop();await rm(folder,{recursive:true,force:true,maxRetries:4})} }
  }
}
