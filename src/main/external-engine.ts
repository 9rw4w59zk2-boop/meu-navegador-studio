import {startIndividualControl} from './individual-control';
import {prepareClientRectsExtension} from './client-rects-extension';
import {probeDeclaredWebGL,diagnoseDeclaredWebGL} from './advanced-webgl-probe';
import {auditControlFlags,type ControlModeAudit} from './automation-control-audit';
import { readEndpointRecord, waitForProfileEndpoint, whileBrowserIsAlive } from './profile-endpoint';
import {localNetworkPermissions,trackingPreferences} from './normal-preferences';
import {useEngine} from './engine-usage';
import {backgroundArguments,type ProfileLaunchOptions} from './background-policy';
import {assertContextAvailable,contextUnavailableReason,BrowserUnavailableError,isBrowserUnavailableError,type BrowserUnavailableReason} from './automation-lifecycle';
import {primaryExecutable,legacyExecutable,bundledRelease} from './primary-engine-path';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {normalRegion,postRenewal} from './normal-region';
import {applyScriptFonts,normalFont,normalLanguages,normalNetworkPreferences,normalSessionRestore} from './normal-preferences';
import {normalLayoutBinary} from './normal-runtime';
import {checkNormalPolicies,ensureIdle,nativeProfilePath,normalBrowser,type NormalBrowser} from './normal-browser';
import { resolveGraphicsPreset, type ResolvedGraphicsPreset } from '../shared/gpu-capabilities';
import {serveNormalInspector} from './normal-inspector';
import {acquireSessionLock,type SessionLock} from './shared-session-lock';
import {compareAgent,verifyNativeAgent,readAgent,type HeadersRead} from '../shared/browser-identity';
import {log} from './log';
import {dimensions} from '../shared/display';
import {geometrySpoofInitArgs,privacy160DesktopLayout} from '../shared/desktop-layout';
import {profilePattern} from '../shared/profile-pattern';
import {assertRouteCompatible,genericGraphicsLabels,labelKeys,fontMask} from '../shared/identity';

import {nativeRtcPolicy} from '../shared/identity';
import type {CookieFormat,ExtensionChange} from '../shared/profiles';
import {cookieArchive,editableCookies,changeCookie,removeCookie} from './cookie-archive';
import {randomUUID} from 'node:crypto';
import {applyDns,applyProfilePreference,readCookieControls} from './native-preferences';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { promisify } from 'node:util';
import { app, safeStorage } from 'electron';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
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
import {keepChromiumAfterLaunchFailure,startupFailureDetail} from '../shared/startup-failure';

export {primaryExecutable} from './primary-engine-path';
let verifiedBundle='';
const verifyingBundles=new Map<string,Promise<void>>();
async function verifyBundledRuntime(binary:string){
  if(process.platform!=='win32')return;
  if(binary===legacyExecutable)return;
  if(!bundledRelease || binary!==join(app.getPath('userData'),'managed-engines',bundledRelease.id,bundledRelease.executable))throw Error('Versão: executável não reconhecido.');
  const names=['chrome.exe','blink_core.dll','blink_modules.dll','content.dll','normal-layout-region.json'];
  const files=names.map(name=>join(dirname(binary),name));
  const stamps=await Promise.all(files.map(file=>stat(file,{bigint:true})));
  const key=files.join('/')+stamps.map(s=>[s.ino,s.size,s.mtimeNs].join(':')).join('/');
  if(key===verifiedBundle)return;
  const pending=verifyingBundles.get(key);
  if(pending)return pending;
  const check=(async()=>{
    for(let i=0;i<files.length;i++){
      const digest=createHash('sha256');for await(const chunk of createReadStream(files[i]))digest.update(chunk);
      if(digest.digest('hex')!==bundledRelease.files[names[i] as keyof typeof bundledRelease.files])throw Error('Versão: componente do motor instalado diverge do pacote aprovado.');
    }
    verifiedBundle=key;
  })();
  verifyingBundles.set(key,check);
  try{await check;}finally{verifyingBundles.delete(key);}
}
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
export async function installedPrivacyVersion(binary=primaryExecutable()){
  if(process.platform!=='win32'){
    return existsSync(binary)?supportedVersion:null;
  }
  const [version]=await fileVersions([binary]);
  return version===supportedVersion?version:null;
}
export async function installedRuntimeInventory(packages:readonly {name:string;file:string;expected:string}[]=[]){
  const builtins=['Privacy160','Privacy160-normal','Privacy160-native-info','Privacy160-normal-metadata'].map(name=>({
    name,file:name==='Privacy160'?primaryExecutable():resolve(__dirname,'../runtime',name,'chrome.exe'),expected:supportedVersion
  }));
  const entries=[...builtins,...packages];
  const versions=await fileVersions(entries.map(entry=>entry.file));
  return entries.map(({name,file,expected},i)=>({name,present:existsSync(file),version:versions[i],recognized:versions[i]===expected}));
}
const canonical = (path: string) => resolve(path).toLowerCase();
type Assets = Awaited<ReturnType<typeof serveInspector>>;
type Running = {requested:IdentitySettings; graphicsAtStartup:ResolvedGraphicsPreset; backgroundArgs:string[]; controlSession:string; controlEnded?:BrowserUnavailableReason; regionCountry?:string; regionPosition?:{latitude:number;longitude:number;accuracy:number|null}; mode:'normal'|'laboratory'; native?:NormalBrowser; localInspector?:Awaited<ReturnType<typeof serveNormalInspector>>; state: EngineState; ready: Promise<void>; context?: BrowserContext; assets?: Assets;
  lock?:SessionLock; rememberTabs?:()=>void; stopTrackingTabs?:()=>void; inspector?: Page; version?: string; closing?: Promise<void>; bridge?:ProfileBridge };

export class ExternalEngine {
  private readonly executable=primaryExecutable();
  private readonly launchedExecutable=new WeakMap<BrowserContext,string>();
  private readonly launchedProcess=new WeakMap<BrowserContext,ChildProcess>();
  private readonly connectedBrowser=new WeakMap<BrowserContext,Browser>();
  private readonly launchAuditByContext=new WeakMap<BrowserContext,string[]>();
  private readonly controlAuditByContext=new WeakMap<BrowserContext,ControlModeAudit>();
  private versionFile?:{stamp:string;version:Promise<string|null>};
  private async checkStorage(id:string, identity:IdentitySettings) {
    await verifyBundledRuntime(this.executable);
    if(process.platform!=='win32'){
      // Host Chrome on Linux; stamp the Lab-supported version so checkEngine accepts opens.
      const version=supportedVersion;
      this.store.checkEngine(id,'privacy160',version,undefined);
      return version;
    }
    const file=await stat(this.executable,{bigint:true});
    const stamp=[file.ino,file.size,file.mtimeNs].join('/');
    if(this.versionFile?.stamp!==stamp)this.versionFile={stamp,version:installedPrivacyVersion(this.executable)};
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
  folder(id: string) { return join(this.store.directory, 'chromium160-profiles', profileId(id)); }
  ensureIdle(id:string){return ensureIdle(this.executable,this.folder(id));}
  runningCount(){return this.running.size;}
  active(id: string) { return this.running.has(id); }
  async ensureAllIdle(binary:string){
    if(canonical(binary)!==canonical(this.executable))return;
    if(this.running.size||this.probes.size)throw Error('Feche os perfis deste motor nos modos Normal e Avançado antes de alterá-lo.');
    for(const profile of this.store.list())if(profile.engine==='privacy160')await this.ensureIdle(profile.id);
  }
  view(id: string) {
    const entry = this.running.get(id), problem = this.errors.get(id);
    return { state: entry?.state ?? (problem ? 'error' as const : 'closed' as const),
      open: !!entry, graphicsAtStartup:entry?.graphicsAtStartup, launchMode:entry?.mode, regionCountry:entry?.regionCountry, engineVersion: entry?.version, problem };
  }
  clearError(id: string) { this.errors.delete(id); }
  // Read-only inventory of policy switches actually passed to the navigation process.
  // Never export proxy credentials, paths, tokens, extensions or arbitrary launch flags.
  launchPolicyAudit(input:unknown):{status:'not-running'|'unavailable'|'captured';switches:string[];control?:ControlModeAudit}{
    const id=profileId(input),entry=this.running.get(id);
    if(!entry || entry.mode!=='laboratory')return {status:'not-running',switches:[]};
    const switches=entry.context && this.launchAuditByContext.get(entry.context);
    const control=entry.context && this.controlAuditByContext.get(entry.context);
    return switches?{status:'captured',switches:[...switches],...(control?{control}:{})}:{status:'unavailable',switches:[]};
  }
  async automationContext(input:unknown):Promise<BrowserContext>{
    const id=profileId(input);
    this.store.get(id);
    const entry=this.running.get(id);
    if(!entry)throw new BrowserUnavailableError('context-closed');
    await entry.ready;
    if(this.running.get(id)!==entry)throw new BrowserUnavailableError('session-replaced');
    if(entry.state==='closing')throw new BrowserUnavailableError('cancelled');
    if(entry.controlEnded)throw new BrowserUnavailableError(entry.controlEnded);
    if(entry.state!=='open' || entry.mode!=='laboratory' || !entry.context)
      throw Error('A janela não está disponível para o controle do modo Avançado.');
    assertContextAvailable(entry.context);
    return entry.context;
  }
  async closeAutomation(id:string,context:BrowserContext){
    const entry=this.running.get(id);
    if(!entry||entry.context!==context||entry.mode!=='laboratory')return;
    await this.close(id,entry);
  }
  private controlEvent(event:string,entry:Running,reason:string){
    if(this.store.workspace!=='advanced'||entry.mode!=='laboratory')return;
    log(event,JSON.stringify({session:entry.controlSession,state:entry.state,reason,
      pages:entry.context?.pages().length??0,connected:entry.context?.browser()?.isConnected()??false}));
  }
  // Internal route tag, removed before Chromium receives its arguments.
  private readonly localPortFilter = 'studio:direct-tcp-filter';
  private async bridge(id:string,saved=this.store.readProxy(id),report=true){
    const identity=id?this.store.identity(id).requested:undefined;
    const dns=identity?.mode==='manual'?identity.dns:undefined;
    const blockedPorts=identity?.mode==='manual'?identity.protectedPorts:undefined;
    if(!blockedPorts?.length && (!saved || (!saved.secret && !dns)))return;
    const creds=saved?.secret?await unseal(saved.secret):undefined;
    return profileProxyBridge(saved?endpointOf(saved.endpoint):undefined,creds,message=>{if(report)this.proxyStatus(id,message);},dns,blockedPorts);
  }
  private route(id: string, bypass?: string,bridge?:ProfileBridge,saved=this.store.readProxy(id)) {
    if (!saved && !bridge) return ['--no-proxy-server'];
    if (saved?.secret && !bridge) throw new Error(proxyErrors.local);
    const { scheme, host, port } = bridge?{scheme:'socks5',host:'127.0.0.1',port:bridge.port}:endpointOf(saved!.endpoint);
    return ['--proxy-server=' + scheme + '://' + host + ':' + port,
      '--proxy-bypass-list=<-loopback>' + (bypass ? ';' + bypass : ''), ...(!saved?[this.localPortFilter]:[])];
  }
  private launchOptions(folder: string, route: string[], identity: IdentitySettings, purpose: 'navigation'|'utility' = 'navigation', rectsExtension?:string,profileKey=basename(folder)) {
    const profileSettings = identity.mode === 'manual' ? identity : undefined;
    // Utility processes keep Chromium's native language defaults when initializing Preferences.
    const manual = purpose === 'navigation' ? profileSettings : undefined;
    const proxiedRoute=!route.includes(this.localPortFilter) && route.some(arg=>arg.startsWith('--proxy-server='));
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
      uiLocale=candidates.find(name=>existsSync(join(dirname(this.executable),'locales',name+'.pak')));
      if(!uiLocale)throw Error('Identidade regional: o idioma da interface não está instalado. Escolha um idioma da interface no editor.');
    }
    const nativeList = langs.length ? ['--lang=' + (uiLocale ?? langs[0]), '--accept-lang=' + langs.join(',')] : [];
    const restrictions = profileSettings?.restrictions ?? [];
    const apiArgs: string[] = [];
    if (manual?.referenceTimeZone) apiArgs.push('--gp-utc='+manual.referenceTimeZone);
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
    // Fingerprints with layout need native Privacy160 screen spoof. Without this,
    // startup "Tela:" checks used to throw and close the just-opened Chromium.
    if (display?.layout) {
      const layoutArgs=privacy160DesktopLayout(display.layout);
      features.push(layoutArgs.feature);
      if (!display.size) windowArgs.push(layoutArgs.windowSizeArg);
    }
    // Keep native Range geometry for selection handles, composition and editing.
    if(manual?.webRTC==='blocked') features.push('Privacy160BlockPeerConnections');
    const fineFeatures = {canvas:'Privacy160FineCanvas',audio:'Privacy160FineAudio',webglExport:'Privacy160FineWebGL'};
    for (const key of profileSettings?.fineNoise ?? []) features.push(fineFeatures[key]);
    if (profileSettings?.canvasStep) features.push('Privacy160FineCanvas:step/'+profileSettings.canvasStep);
    if (profileSettings?.audioBits) features.push('Privacy160FineAudio:bits/'+profileSettings.audioBits);
    if (manual?.virtualCameras !== undefined) apiArgs.push('--use-fake-device-for-media-stream=device-count='+manual.virtualCameras);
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
        features.push(feature+':key/'+profilePattern(profileKey,surface));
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
    const binary=manual?.nativeWebglInfo && existsSync(sibling)?sibling:this.executable;
    const args=['--user-data-dir=' + folder, '--no-first-run',
        '--no-default-browser-check', '--disable-sync', '--disable-background-networking', '--disable-component-update',
        ...route.filter(arg=>arg!==this.localPortFilter), ...(rectsExtension?['--load-extension='+rectsExtension]:[]), ...(manual?.launchFlags?.filter(arg=>arg!=='--restore-last-session') ?? []), ...rtcArgs, ...nativeList, ...hardwareArgs, ...windowArgs, ...apiArgs, ...featureArgs];
    return {args,binary,env,manual,display,langs};
  }
  private async launch(folder:string,route:string[],identity:IdentitySettings,purpose:'navigation'|'utility'='navigation',backgroundArgs:string[]=[],profileName?:string){
    const launchFolder=await nativeProfilePath(this.executable,folder);
    const rectsExtension=purpose==='navigation'
      ? await prepareClientRectsExtension(launchFolder, identity.mode==='manual' && !!identity.clientRectsNoise,identity.mode==='manual'?identity.rtcRelay:undefined,identity.mode==='manual'?identity.deviceName:undefined) : undefined;
    const {args,binary,env,manual,display,langs}=this.launchOptions(launchFolder,route,identity,purpose,rectsExtension,basename(folder));
    const useCorrected=purpose==='navigation' && binary===this.executable && existsSync(join(dirname(binary),'../Privacy160-normal/normal-layout-region.json'));
    const realReadback=purpose==='navigation' && manual?.nativeWebglInfo && manual.noise?.includes('webglExport');
    const inPlace=binary!==legacyExecutable && binary===this.executable;
    if(inPlace)await verifyBundledRuntime(binary);
    const checkedBinary=process.platform==='win32'
      ? realpathSync.native(inPlace?binary:realReadback?await normalLayoutBinary(this.executable,true,true):useCorrected?await normalLayoutBinary(binary,!!manual?.noise?.includes('webglExport')):binary)
      : binary;
    const releaseUse=useEngine(checkedBinary);
    try {
    const linuxArgs=process.platform==='win32'?[]:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader-webgl'];
    // Navigation attaches to the existing persistent browser context.
    void display;
    if(purpose==='utility'){
      const context=await chromium.launchPersistentContext(launchFolder,{executablePath:checkedBinary,chromiumSandbox:process.platform==='win32',ignoreDefaultArgs:true,
        args:[...args,...backgroundArgs,...linuxArgs,'--remote-debugging-pipe','--headless=new','about:blank'],env,headless:false,
        viewport:null, timeout: 120000,
        ...(manual?.launchFlags?.includes('--force-dark-mode') ? {colorScheme:null} : {}),
        ...(manual?.launchFlags?.includes('--force-prefers-reduced-motion') ? {reducedMotion:null} : {}),
        locale: langs.length === 1 ? langs[0] : undefined, timezoneId: manual?.referenceTimeZone ?? undefined,
        handleSIGINT: false, handleSIGHUP: false, handleSIGTERM: false });
      this.launchedExecutable.set(context,canonical(checkedBinary));
      context.once('close',releaseUse);context.browser()?.once('disconnected',releaseUse);
      return context;
    }
    const baseArgs=[...args,...backgroundArgs,...linuxArgs];
    const spawnNavigation=(control:string[])=>spawn(checkedBinary,[...baseArgs,...control,'about:blank'],{env,stdio:'ignore',windowsHide:false});
    const connect=(url:string,timeout:number)=>chromium.connectOverCDP(url,{timeout});
    const automatic=async()=>{
      const endpointFile=join(folder,'DevToolsActivePort');
      const previous=await readEndpointRecord(endpointFile);
      const args=['--remote-debugging-port=0','--remote-debugging-address=127.0.0.1'];
      const child=spawnNavigation(args);
      try{
        const deadline=Date.now()+120000;
        const endpoint=await waitForProfileEndpoint(endpointFile,previous,child,deadline);
        const browser=await whileBrowserIsAlive(child,()=>connect(endpoint,Math.max(1,deadline-Date.now())));
        return {child,browser,args};
      }catch(error){child.kill();throw error;}
    };
    const control=process.platform==='win32' && this.store.workspace==='advanced' && process.env.STUDIO_CDP_RECOVERY!=='1'
      ? await startIndividualControl(spawnNavigation,connect) : await automatic();
    const {child,browser}=control;
    const launchArgs=[...baseArgs,...control.args];
    const policyNames=new Set(['--gp-private-hardware','--gp-utc','--disable-webgl2',
      '--gp-block-canvas-readback','--enable-features','--disable-features',
      '--gp-canvas-noise-seed','--webrtc-ip-handling-policy','--lang','--accept-lang',
      '--force-device-scale-factor','--window-size','--use-screen-work-area']);
    const policySwitches=launchArgs.filter(arg=>policyNames.has(arg.split('=')[0]));
    try{
      // Prefer the persistent context Chromium already opened — never create a
      // Playwright context with viewport/screen (DeviceMetricsOverride crash).
      const context=browser.contexts()[0]??await browser.newContext({viewport:null});
      this.launchedExecutable.set(context,canonical(checkedBinary));
      this.launchAuditByContext.set(context,policySwitches);
      this.controlAuditByContext.set(context,auditControlFlags(launchArgs));
      this.launchedProcess.set(context,child);
      this.connectedBrowser.set(context,browser);
      const stop=()=>{
        releaseUse();
        try{child.kill();}catch{ /* already exited */ }
        void browser.close().catch(()=>undefined);
      };
      context.once('close',stop);browser.once('disconnected',stop);
      await this.applyHostGraphicsSettings(context,manual);
      return context;
    }catch(error){
      try{child.kill();}catch{ /* ignore */ }
      throw error;
    }
    } catch(error){releaseUse();throw error;}
  }
  private async applyHostGraphicsSettings(context:BrowserContext,manual:Extract<IdentitySettings,{mode:'manual'}>|undefined){
    // Host Chrome (Linux CI) has no Privacy160DeclaredWebGL; patch only there.
    if(process.platform==='win32')return;
    const labels=manual?.webglLabels;
    const local=manual?.localWebgl?.mode==='mask'?manual.localWebgl:undefined;
    const cfg=labels??(local?{vendor:local.vendor,renderer:local.renderer,unmaskedVendor:local.unmaskedVendor,unmaskedRenderer:local.unmaskedRenderer}:undefined);
    if(!cfg)return;
    await context.addInitScript((config)=>{
      const VENDOR=0x1f00,RENDERER=0x1f01,UNMASKED_VENDOR_WEBGL=0x9245,UNMASKED_RENDERER_WEBGL=0x9246;
      const debugInfo={UNMASKED_VENDOR_WEBGL,UNMASKED_RENDERER_WEBGL};
      function patch(proto:unknown){
        const target=proto as {
          getParameter?:(...args:any[])=>any;
          getExtension?:(...args:any[])=>any;
          __webglPatched?:boolean;
        }|undefined;
        if(!target||typeof target.getParameter!=='function'||target.__webglPatched)return;
        const origParam=target.getParameter;
        const origExt=typeof target.getExtension==='function'?target.getExtension.bind(target):undefined;
        const param=function(this:unknown,pname:number){
          if(pname===UNMASKED_VENDOR_WEBGL)return config.unmaskedVendor;
          if(pname===UNMASKED_RENDERER_WEBGL)return config.unmaskedRenderer;
          if(pname===VENDOR)return config.vendor;
          if(pname===RENDERER)return config.renderer;
          return origParam.apply(this,arguments as unknown as []);
        } as ((...args:any[])=>any)&{__webglPatched?:boolean};
        param.__webglPatched=true;
        Object.defineProperty(target,'getParameter',{value:param,configurable:true,writable:true});
        if(origExt){
          Object.defineProperty(target,'getExtension',{value:function(this:unknown,name:string){
            if(name==='WEBGL_debug_renderer_info')return debugInfo;
            return origExt(name);
          },configurable:true,writable:true});
        }
        target.__webglPatched=true;
      }
      patch(window.WebGLRenderingContext&&window.WebGLRenderingContext.prototype);
      patch(window.WebGL2RenderingContext&&window.WebGL2RenderingContext.prototype);
    },cfg);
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
    if(process.platform!=='win32'){
      const version=(info[2].match(/^\d+(?:\.\d+){2,}/)?.[0]) || supportedVersion;
      if(!info[0] || canonical(dirname(info[1]))!==canonical(folder))
        throw new Error('Executável, versão ou diretório do Chromium 160 divergente.');
      return {version,executable:info[0]};
    }
    const version = info[2].match(/^160\.0\.8176\.0\b/)?.[0];
    if (!version || canonical(info[0]) !== this.launchedExecutable.get(page.context()) || !info[1] || canonical(realpathSync.native(dirname(info[1]))) !== canonical(realpathSync.native(folder)))
      throw new Error('Executável, versão ou diretório do Chromium 160 divergente.');
    return {version,executable:info[0]};
  }
  async open(profile: Profile, mode:Running['mode'],routeAlreadySelected=false,options:ProfileLaunchOptions={}) {
    if (this.stopping) throw new Error('Gerenciador encerrando.');
    if (this.active(profile.id)) throw new Error('Este perfil já está em uso.');
    this.errors.delete(profile.id);
    const requested = this.store.identity(profile.id).requested;
    const entry: Running = { mode, requested, controlSession:randomUUID(), backgroundArgs:backgroundArguments(this.store.workspace,mode,options), graphicsAtStartup: resolveGraphicsPreset(requested.graphicsPreset),
      state: 'starting', ready: Promise.resolve() };
    this.running.set(profile.id, entry);
    entry.ready = mode==='normal'?this.startNormal(profile,entry,routeAlreadySelected):this.start(profile, entry);
    this.changed();
    return entry.ready;
  }
  private nativePosition(fix:undefined|{latitude:number; longitude:number; accuracy:number}) {
    if(process.platform!=='win32' || this.executable===legacyExecutable ||
       !bundledRelease?.ipPosition)
      throw Error('Localização por IP na abertura normal exige o motor com suporte regional.');
    return '--studio-ip-position='+(fix?[fix.latitude,fix.longitude,fix.accuracy].join(','):'unavailable');
  }
  /** Resolve the effective browser region BEFORE spawning Chromium.
   * A proxied profile uses the proxy's exit IP, never the host country or a
   * stale timezone/language imported from an unrelated fingerprint.
   * Stored manual fingerprint fields and cookies are not rewritten. */
  private async effectiveRegion(id:string,requested:IdentitySettings){
    const proxy=this.store.readProxy(id);
    const manual=requested.mode==='manual'?requested:undefined;
    if(proxy){
      const policy={
        endpoint:'https://ipwho.is/',zone:true,
        location:!!manual?.ipRegion?.location,proxyLocale:true as const,requireProxy:true as const
      };
      // Keep the same authenticated proxy for both independent observers.
      // A temporary outage of ipwho.is must not force users to click Abrir
      // repeatedly. Never bypass the proxy or disable certificate validation.
      const proxyEndpoint=endpointOf(proxy.endpoint);
      const credentials=proxy.secret?await unseal(proxy.secret):undefined;
      let selectedPolicy=policy;
      let result:Awaited<ReturnType<typeof normalRegion>>;
      try{
        result=await normalRegion(policy,undefined,proxyEndpoint,credentials,manual?.dns);
      }catch(primaryError){
        // ipapi.co supplies IP/country/IANA timezone and language but does not
        // supply an accuracy radius; don't claim location-policy compliance
        // from an insufficient secondary response.
        if(policy.location)throw primaryError;
        const detail=primaryError instanceof Error?primaryError.message:'';
        if(/certificado|certificate|autentic|autenticaç|recusada pelo proxy|inválid|sem confiança/i.test(detail))throw primaryError;
        const backupPolicy={...policy,endpoint:'https://ipapi.co/json/'};
        try{
          result=await normalRegion(backupPolicy,undefined,proxyEndpoint,credentials,manual?.dns);
          selectedPolicy=backupPolicy;
        }catch(backupError){
          const second=backupError instanceof Error?backupError.message:'falha desconhecida';
          throw Error('Identidade regional: os dois observadores HTTPS falharam pelo proxy. Principal: '+detail+'; reserva: '+second);
        }
      }
      if(!result.zone || !result.locale || !result.country)
        throw Error('Identidade regional: o proxy não confirmou idioma, país e fuso. A abertura foi cancelada.');
      const base:Extract<IdentitySettings,{mode:'manual'}>=manual??{
        version:1,mode:'manual',languages:[],webRTC:'inherit',referenceTimeZone:null
      };
      const effective:IdentitySettings={...base,
        // Discard a UI locale from a different imported region at launch only.
        uiLanguage:undefined,languages:[result.locale],referenceTimeZone:result.zone,
        ipRegion:{...selectedPolicy,zone:false}
      };
      return {effective,region:result,observer:selectedPolicy.endpoint};
    }
    if(manual?.ipRegion){
      const policy=manual.ipRegion;
      const region=await normalRegion({...policy,zone:!manual.referenceTimeZone && (policy.zone || !!policy.proxyLocale)},
        manual.languages[0],undefined,undefined,manual.dns);
      return {effective:{...manual,languages:manual.languages.length?manual.languages:(region.locale?[region.locale]:[]),
        referenceTimeZone:manual.referenceTimeZone??region.zone??null} as IdentitySettings,region,observer:policy.endpoint};
    }
    return {effective:requested,region:undefined,observer:undefined};
  }

  private async startNormal(profile:Profile,entry:Running,routeAlreadySelected:boolean){
    const id=profile.id,folder=this.folder(id),identity=entry.requested;
    let releaseUse:(()=>void)|undefined;
    let released=false;
    const release=()=>{
      if(released)return;
      released=true;releaseUse?.();
      entry.localInspector?.close();
      entry.bridge?.stop();
      void entry.lock?.release();
      if(this.running.get(id)===entry)this.running.delete(id);
      this.changed();
    };
    try{
      releaseUse=useEngine(this.executable);
      await checkNormalPolicies(identity,this.store.media(id),folder,this.store.startupRoute(id));
      assertRouteCompatible(identity,!!this.store.readProxy(id));
      if(this.store.sharedLock(id))entry.lock=await acquireSessionLock(this.store.sharedLockId(id),()=>{
        if(this.running.get(id)!==entry)return;
        this.errors.set(id,'Bloqueio compartilhado: conexão interrompida.');
        void this.close(id,entry).catch(()=>log('shared-lock-close-failed'));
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
      const {effective,region}=await this.effectiveRegion(id,identity);
      const regionPolicy=effective.mode==='manual'?effective.ipRegion:undefined;
      if(region){
        if(regionPolicy?.location)route.push(this.nativePosition(region.position));
        entry.regionCountry=region.country;
        entry.regionPosition=region.estimate;
      }
      validateRegionalLocale(effective);
      const launchFolder=await nativeProfilePath(this.executable,folder);
      const rectsExtension=await prepareClientRectsExtension(launchFolder, effective.mode==='manual' && !!effective.clientRectsNoise,effective.mode==='manual'?effective.rtcRelay:undefined,effective.mode==='manual'?effective.deviceName:undefined);
      const {args,binary:standard,env,manual}=this.launchOptions(launchFolder,route,effective,'navigation',rectsExtension,basename(folder));
      const layout=manual?.display?.layout,lang=manual?.languages[0],zone=manual?.referenceTimeZone;
      const useLabRuntime=standard===this.executable && existsSync(join(dirname(standard),'../Privacy160-normal/normal-layout-region.json'));
      const inPlace=standard!==legacyExecutable && standard===this.executable;
      const binary=inPlace?standard:manual?.nativeWebglInfo?await normalLayoutBinary(this.executable,!!manual.noise?.includes('webglExport'),true):
        layout||lang||zone||useLabRuntime?await normalLayoutBinary(standard,!!manual?.noise?.includes('webglExport')):standard;
      if(regionPolicy?.location && binary!==this.executable)
        throw Error('Localização por IP indisponível no componente alternativo selecionado.');
      diagnostics.executable=binary;
      const media=this.store.media(id);
      const blocks=[...(media.camera==='block'?['VideoCapture','blocked']:[]),...(media.microphone==='block'?['AudioCapture','blocked']:[])];
      if(blocks.length)args.push('--force-fieldtrials=PermissionsKillSwitch/Profile/','--force-fieldtrial-params=PermissionsKillSwitch.Profile:'+blocks.join('/'));
      const features=[];
      if(lang)features.push('Privacy160ContentLocale:name/'+lang);
      // launchOptions already emitted the layout trial and its window size.
      if(features.length){
        const index=args.findIndex(arg=>arg.startsWith('--enable-features='));
        if(index>=0)args[index]+=','+features.join(',');else args.push('--enable-features='+features.join(','));
      }
      await trackingPreferences(folder,manual?.dnt,!!manual?.blockThirdPartyCookies);
      await localNetworkPermissions(folder,!!manual?.blockLocalNetwork);
      await normalNetworkPreferences(folder,manual?.dns,manual?.geolocation,manual?.fallbackEncoding,manual?.locationOrigins);
      await normalLanguages(folder,!!lang);
      await normalFont(folder,manual?.sansFamily);
      await applyScriptFonts(folder,!!manual?.scriptFonts);
      await normalSessionRestore(folder);
      // Chromium 160 patched: native avatar label (no extension and no popup).
      args.push('--studio-profile-name='+profile.name);
      const restore=manual?.launchFlags?.includes('--restore-last-session');
      const marker=join(folder,'privacy160-normal-tabs');
      let urls=[profile.home||'about:blank',...(manual?.startupPages??[])];
      // Session restoration is now automatic for every Normal profile, not an
      // advanced-only setting. No CDP or renderer script is involved.
      const sets=await Promise.all(['Sessions','Sessions_Encrypted'].map(name=>
        readdir(join(folder,'Default',name)).catch((err:NodeJS.ErrnoException)=>{
          if(err.code!=='ENOENT')throw err;return [];
        })));
      const sessions=sets.flat();
      const nativeSessions=sessions.some(name=>/^(?:Session_|Tabs_)\d+$/.test(name));
      const saved=restore && !existsSync(marker)?await this.restoredTabs(id):[];
      if(saved.length)urls=saved;
      else if(nativeSessions){
        args.push('--restore-last-session');
        urls=[];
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
      if(gate && !await gate.completed)throw Error('Abertura normal: verificação pendente ou recusada ('+gate.phase+').');
      if(entry.closing || this.running.get(id)!==entry)throw Error('Janela fechada durante a inicialização.');
      if(gate && urls.length>1)await native.openVerifiedPages(urls.slice(1));
      if(restore)await writeFile(marker,'1',{encoding:'utf8'});
      entry.version=version;
      if(entry.state==='starting')entry.state='open';
      this.changed();
    }catch(error){
      const message=error instanceof Error && /^(Abertura normal:|Client Rects:|Bloqueio compartilhado:|Versão:|Abas:|O perfil exige|WebRTC:|Identidade regional:|Localização:|Configure um proxy|Proxy:)/.test(error.message)
        ? error.message:error instanceof Error && Object.values(proxyErrors).some(s=>s===error.message)?error.message:'Abertura normal: não foi possível confirmar a janela do perfil no Windows.';
      this.errors.set(id,message);
      try{await entry.native?.close();}catch{
        entry.state='error';this.changed();throw Error(message+' Feche a janela pelo Windows.');
      }
      release();throw Error(message);
    }
  }
  async normalInspector(id:string){
    const entry=this.running.get(id);
    if(entry?.mode!=='normal' || entry.state!=='open' || !entry.localInspector)throw Error('Abra primeiro o perfil no modo normal.');
    return entry.localInspector.url;
  }

  /**
   * Advanced Mode open path: launch Chromium and leave it open.
   * Avoids Browser.getWindowForTarget / setWindowBounds / chrome://version /
   * prefs-internals / Fontes / WebRTC hard gates during startup — those CDP and
   * chrome:// probes have killed Privacy160 mid-check (flash open then die).
   * Geometry: Privacy160DesktopLayout at launch + JS spoof backup (no DeviceMetricsOverride).
   */
  private async openLaboratoryAlive(
    profile: Profile,
    entry: Running,
    context: BrowserContext,
    assets: Assets,
    folder: string,
    meta: ExternalMeasurement,
    effective: IdentitySettings,
    isReleased: () => boolean,
  ) {
    const id = profile.id;
    const layout = effective.mode === 'manual' ? effective.display?.layout : undefined;
    if (layout) {
      const geometry = geometrySpoofInitArgs(layout);
      await context.addInitScript((g) => {
        const define = (target: object, key: string, value: number) => {
          try {
            Object.defineProperty(target, key, { get: () => value, configurable: true });
          } catch { /* page may already lock the property */ }
        };
        define(window.screen, 'width', g.screenWidth);
        define(window.screen, 'height', g.screenHeight);
        define(window.screen, 'availWidth', g.screenWidth);
        define(window.screen, 'availHeight', g.screenHeight);
        define(window, 'innerWidth', g.innerWidth);
        define(window, 'innerHeight', g.innerHeight);
        define(window, 'outerWidth', g.outerWidth);
        define(window, 'outerHeight', g.outerHeight);
      }, geometry);
    }
    // Soft: never let Browser.* CDP abort a live laboratory window.
    try {
      const browserSession = await context.browser()!.newBrowserCDPSession();
      try { await browserSession.send('Browser.setDownloadBehavior', { behavior: 'default' }); }
      finally { await browserSession.detach().catch(() => {}); }
    } catch (error) {
      log('lab-skip-download-behavior ' + (error instanceof Error ? error.message : error));
    }
    const media = this.store.media(id);
    await applyMedia(context, media);
    meta.media = media;
    await entry.bridge?.attach(context);
    if (isReleased() || entry.controlEnded) throw new BrowserUnavailableError(entry.controlEnded ?? 'context-closed');
    const tab = context.pages().find((p) => !p.isClosed()) ?? await context.newPage();
    // Soft version stamp only — do not navigate chrome://version (can kill CEF).
    entry.version = meta.version = context.browser()!.version();
    meta.runtime = {
      profileId: id,
      engine: 'privacy160',
      version: entry.version,
      executable: this.launchedExecutable.get(context) ?? this.executable,
      source: 'Versão informada pelo navegador conectado na abertura do Avançado',
    };
    // The configured layout is available via requested. Only the Inspector can report a measured layout.
    const home = profile.home || 'about:blank';
    await tab.goto(home, { waitUntil: 'commit', timeout: 15000 }).catch(() => {
      /* Chromium shows its own error page */
    });
    if (isReleased() || entry.controlEnded || tab.isClosed())
      throw new BrowserUnavailableError(entry.controlEnded ?? 'context-closed');
    // Register last-page observer only after the user tab is ready — never during probes.
    const observe = (page: Page) =>
      page.once('close', () => {
        if (
          this.running.get(id) === entry &&
          entry.state === 'open' &&
          !isReleased() &&
          context.pages().filter((p) => !p.isClosed()).length === 0
        ) {
          this.controlEvent('advanced-last-page-closed', entry, 'last-page-closed');
          void this.close(id, entry).catch(() => {});
        }
      });
    context.on('page', observe);
    context.pages().forEach(observe);
    log('lab-open-alive ' + id);
    if(effective.mode==='manual' && effective.webglLabels){
      // Advisory only. A slow renderer must never hold a startup slot.
      void diagnoseDeclaredWebGL(effective,()=>probeDeclaredWebGL(tab))
        .then(result=>log('advanced-catalog-webgl '+id,result.join(' · ')||'confirmado'));
    }
    void folder;
    void assets;
  }

  private async start(profile: Profile, entry: Running) {
    const id = profile.id;
    try {
      if(this.store.sharedLock(id)){
        entry.lock=await acquireSessionLock(this.store.sharedLockId(id),()=>{
          if(this.running.get(id)!==entry)return;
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
      await localNetworkPermissions(folder,entry.requested.mode==='manual' && !!entry.requested.blockLocalNetwork);
      const privacy=entry.requested.mode==='manual'?entry.requested:undefined;
      await trackingPreferences(folder,privacy?.dnt,!!privacy?.blockThirdPartyCookies);
      const location=privacy?.geolocation;
      const origins=entry.requested.mode==='manual'?entry.requested.locationOrigins:undefined;
      await normalNetworkPreferences(folder,undefined,location==='allow'&&!origins?.length?undefined:location,undefined,origins);
      await normalLanguages(folder,false);
      await normalFont(folder,undefined,true);
      await applyScriptFonts(folder,entry.requested.mode==='manual' && !!entry.requested.scriptFonts);
      await mkdir(folder, { recursive: true });
      const route = this.route(id, assets.authority,entry.bridge);
      const {effective,region,observer}=await this.effectiveRegion(id,meta.requested);
      if(region){entry.regionCountry=region.country;entry.regionPosition=region.estimate;}
      if(effective.mode==='manual' && effective.languages.length)
        await this.initializeNativeLanguages(folder, route, effective);
      if(region && observer) meta.ipRegion={
        observer:new URL(observer).origin,zone:region.zone??null,position:!!region.position,at:new Date().toISOString(),
        ...(region.locale && effective.mode==='manual'?{language:effective.languages[0]}:{})};
      await unlink(join(folder,'privacy160-normal-tabs')).catch((err:NodeJS.ErrnoException)=>{if(err.code!=='ENOENT')throw err;});
      const useNativePosition=process.platform==='win32' && effective.mode==='manual' && !!effective.ipRegion?.location;
      if(useNativePosition)route.push(this.nativePosition(region?.position));
      else if(effective.mode==='manual' && effective.ipRegion?.location && !region?.position)
        throw Error('Geolocalização: o serviço não informou a precisão em metros e este motor não suporta posição indisponível.');
      const context = entry.context = await this.launch(folder,[...route,'--studio-profile-name='+profile.name],effective,'navigation',entry.backgroundArgs,profile.name);
      if(entry.lock?.lost)throw Error('Bloqueio compartilhado: conexão interrompida.');
      let released = false;
      const release = (reason:BrowserUnavailableReason) => {
        if (released) return;
        released = true;entry.controlEnded=reason;
        this.controlEvent('advanced-control-ended',entry,entry.closing?'requested-close':reason);
        entry.stopTrackingTabs?.();
        void entry.lock?.release();
        entry.bridge?.stop();
        assets.close();
        if (entry.state !== 'starting' && this.running.get(id) === entry) this.running.delete(id);
        this.changed();
      };
      context.once('close',()=>release(contextUnavailableReason(context)??'context-closed'));
      context.browser()!.once('disconnected',()=>{
        // This event can follow context.close. Keep it separate so a transport
        // observation is not silently converted into a claimed process exit.
        this.controlEvent('advanced-transport-disconnected',entry,entry.closing?'requested-close':'connection-lost');
        release('connection-lost');
      });
      assertContextAvailable(context);
      this.controlEvent('advanced-control-created',entry,'launch');
      const geoPermission = meta.requested.mode === 'manual' ? meta.requested.geolocation : undefined;
      // Ask uses Chromium's per-site decision, including any saved consent.
      if (geoPermission === 'allow' || geoPermission === 'block') {
        const controller = await context.browser()!.newBrowserCDPSession();
        const origins=geoPermission==='allow' && meta.requested.mode==='manual'?meta.requested.locationOrigins:undefined;
        // Chromium releases permission overrides on session detach.
        for(const origin of origins??[undefined])await controller.send('Browser.setPermission', {permission:{name:'geolocation'},origin,
          setting:geoPermission === 'allow' ? 'granted' : 'denied'});
      }
      if(!useNativePosition && meta.requested.mode==="manual" && meta.requested.ipRegion?.location && region?.position) await context.setGeolocation(region.position);
      // Advanced laboratory: open-and-stay. Full chrome:// / Browser.* CDP verification
      // has crashed Privacy160/CEF mid-check (abre e fecha).
      if(entry.mode==='laboratory'){
        await this.openLaboratoryAlive(profile,entry,context,assets,folder,meta,effective,()=>released);
        assertContextAvailable(context);
        if(released||entry.controlEnded)throw new BrowserUnavailableError(entry.controlEnded??'context-closed');
        if(entry.state==='starting')entry.state='open';
        this.changed();
        return;
      }
      const webgl = entry.requested.mode === 'manual' ? entry.requested.localWebgl : undefined;
      // Windows Privacy160 applies declared WebGL natively; JS hooks trigger Masking detected.
      if (
        process.platform!=='win32' &&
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
      const media=this.store.media(id);
      await applyMedia(context,media);
      meta.media=media;
      await entry.bridge?.attach(context);
      // A background process may outlive its last native window. Release only this profile.
      const observe = (page: Page) => page.once('close', () => {
        if (this.running.get(id)===entry && entry.state === 'open' && !released && context.pages().length === 0){
          this.controlEvent('advanced-last-page-closed',entry,'last-page-closed');
          void this.close(id,entry).catch(() => {});
        }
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
      if(effective.mode==='manual' && effective.nativeWebglInfo && canonical(verified.executable)===canonical(this.executable)){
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
        if (!confirmed){
          // Host Chrome on Linux cannot honor --gp-private-hardware; Privacy160 on Windows must.
          if(process.platform==='win32')throw new Error('Hardware: a leitura inicial excedeu o limite ou estava indisponível.');
          log('hardware-soft-skip-linux');
        }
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
      if(manual?.blockThirdPartyCookies)meta.cookieControls=await readCookieControls(page);
      meta.fallbackEncoding=await applyProfilePreference(page,folder,'intl.charset_default',manual?.fallbackEncoding);
      meta.sansFamily=await applyProfilePreference(page,folder,'webkit.webprefs.fonts.sansserif.Zyyy',manual?.sansFamily);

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
      assertContextAvailable(context);
      if(released||entry.controlEnded)throw new BrowserUnavailableError(entry.controlEnded??'context-closed');
      if (entry.state === 'starting') entry.state = 'open';
      this.changed();
    } catch (cause) {
      const detail=startupFailureDetail(cause,Object.values(proxyErrors));
      const launched=!!entry.context?.browser()?.isConnected();
      // Once Chromium is up, do not close it because a Tela:/Fontes:/WebRTC: check failed.
      if(keepChromiumAfterLaunchFailure(cause,{
        launched,
        closing:!!entry.closing,
        browserUnavailable:isBrowserUnavailableError(cause)||!!entry.controlEnded,
      })){
        this.errors.set(id, detail);
        if(entry.state==='starting')entry.state='open';
        this.controlEvent('advanced-startup-degraded',entry,'startup-check-failed');
        log('advanced-startup-degraded '+detail);
        this.changed();
        return;
      }
      this.controlEvent('advanced-startup-failed',entry,isBrowserUnavailableError(cause)?cause.reason:entry.closing?'cancelled':'startup-check-failed');
      await entry.context?.close().catch(() => {});
      await entry.lock?.release();
      entry.assets?.close();
      entry.bridge?.stop();
      if (this.running.get(id) === entry) this.running.delete(id);
      if(!this.running.has(id))this.errors.set(id, isBrowserUnavailableError(cause)?cause.message:detail);
      this.changed();
      if(isBrowserUnavailableError(cause))throw cause;
      throw new Error(detail);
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
  async close(id: string,expected?:Running) {
    const entry = this.running.get(id);
    if (!entry || (expected && entry!==expected)) return;
    if (!entry.closing) {
      const failedOpening=entry.state==='error';
      this.controlEvent('advanced-close-requested',entry,'owner-request');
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
      }).catch((error:unknown) => {
        if (this.running.get(id) !== entry) return;
        entry.closing = undefined;
        entry.state = failedOpening?'error':'open';
        this.changed();
        if(error instanceof Error && error.message.startsWith('Fechamento normal:'))throw error;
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
    return this.cookieContext(id,scope!=='persistent',ctx=>editableCookies(ctx,this.store.bindingId(id),scope==='session'?'session':'persistent'));
  }
  changeCookie(id:string,token:string,value:string,scope:CookieScope) {
    return this.cookieContext(id,scope!=='persistent',ctx=>changeCookie(ctx,this.store.bindingId(id),token,value,scope==='session'?'session':'persistent'));
  }
  removeCookie(id:string,token:string,scope:CookieScope){
    return this.cookieContext(id,scope!=='persistent',ctx=>removeCookie(ctx,this.store.bindingId(id),token,scope==='session'?'session':'persistent'));
  }
  archiveCookies(id:string,path:string,action:'export'|'import',scope:CookieScope,format:CookieFormat) {
    return this.cookieContext(id,scope!=='persistent',ctx=>cookieArchive(ctx,this.store.bindingId(id),path,action,scope==='session'?'session':'persistent',format));
  }

  private maintenance<T>(id:string,run:(ctx:BrowserContext,page:Page)=>Promise<T>) {
    return this.track(async uuid=>{
      const folder=this.folder(uuid);
      let ctx:BrowserContext|undefined;
      const lock=this.store.sharedLock(uuid)?await acquireSessionLock(this.store.sharedLockId(uuid),()=>{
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
