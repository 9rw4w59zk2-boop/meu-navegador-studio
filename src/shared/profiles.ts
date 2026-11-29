import type { IdentitySettings } from './identity';
import type { ParsedProxy, ProxyAuth, ProxyDraft, ProxyEndpoint, ProxyResult, ProxyView } from './proxy';

export type Engine = 'electron' | 'privacy160';
export type EngineState = 'closed' | 'starting' | 'open' | 'closing' | 'error';

export interface Settings {
  engine?: Engine;
  requiredChromium?: string;
  name: string;
  group: string;
  tags?: string;
  home: string;
}

export interface Profile extends Settings {
  engine: Engine;
  id: string;
  created: number;
  updated: number;
}

export interface ProfileView extends Profile {
  catalogReference?:string;
  observation: import('./observation').Observation | null;
  state: EngineState;
  engineVersion?: string;
  graphicsAtStartup?: import('./gpu-capabilities').ResolvedGraphicsPreset;
  regionCountry?:string;
  launchMode?: 'normal'|'laboratory';
  sharedLock?: boolean;
  problem?: string;
  open: boolean;
  ipObserver?:string|null;
  startupRoute?: import('./proxy').StartupRoute;
  proxy: ProxyView | null;
}

export type CookieScope = 'persistent'|'session'|'livePersistent';
export interface CreationOptions {
  catalog?:import('./fingerprint-pool').CatalogChoice;
  extensionIds?:string[];
  identity:IdentitySettings;
  proxy:ProxyDraft;
  media?:import('./media').MediaPolicy;
  sharedLock:boolean;
}
export interface ProfilesAPI {
  onProxyPaste(callback:(result:ParsedProxy[]|'pending'|'invalid')=>void):()=>void;
  discardProxyPaste(ticket:string):Promise<void>;
  extensions(id:string,change?:ExtensionChange):Promise<{id:string;name:string;version:string;enabled:boolean;permissions:string[];hostPermissions:string[];warnings:string[]|null;source:string;canChange:boolean}[]>;
  editableCookies(id:string,scope?:CookieScope):Promise<{token:string;domain:string;path:string;name:string;partition?:string;crossSite?:boolean}[]>;
  removeCookie(id:string,token:string,scope?:CookieScope):Promise<boolean>;
  changeCookie(id:string,token:string,value:string,scope?:CookieScope):Promise<void>;
  cookieArchive(id:string,action:'import'|'export',scope?:CookieScope,format?:CookieFormat):Promise<{count:number;skipped:number}|null>;
  getMedia(id:string):Promise<import('./media').MediaPolicy>;
  setMedia(id:string,policy:import('./media').MediaPolicy):Promise<void>;
  resetMedia(id:string):Promise<boolean>;
  getIdentity(id: string): Promise<IdentitySettings>;
  setIdentity(id: string, settings: IdentitySettings): Promise<void>;
  replaceCatalog(id:string,choice:import('./fingerprint-pool').CatalogChoice):Promise<string>;
  assignMissingCatalog(ids:string[]):Promise<{assigned:number;failed:string[]}>;
  inspect(id: string): Promise<void>;
  revealProxyCredentials(id:string):Promise<{username:string;password:string}|null>;
  setProxy(id: string, proxy: ProxyEndpoint | null, credentials: ProxyAuth): Promise<boolean>;
  setSharedLock(id:string,enabled:boolean):Promise<void>;
  rotationOrigin(id:string):Promise<string|null>;
  setRotationOrigin(id:string,origin:string|null):Promise<void>;
  rotationAuthorization(id:string,action:'status'|'enter'|'clear'):Promise<boolean>;
  renewProxy(id:string):Promise<{before:string;after:string|null}>;
  standby(id:string):Promise<ProxyView|null>;
  setIpObserver(id:string,url:string|null):Promise<void>;
  setStartupRoute(id:string,mode:import('./proxy').StartupRoute):Promise<void>;
  updateStandby(id:string,action:'remember'|'switch'|'forget'):Promise<ProxyView|null>;
  extensionLibrary(id?:string):Promise<{id:string;name:string;assigned:boolean}[]>;
  extensionDetails(profile:string,id:string):Promise<void>;
  visitExtension(profile:string,id:string):Promise<void>;
  forgetExtension(id:string):Promise<void>;
  registerExtension(id:string,name:string):Promise<void>;
  assignExtensions(id:string,ids:string[]):Promise<void>;
  reconnectStandby(id:string):Promise<boolean>;
  importEndpoints(items:ProxyEndpoint[]):Promise<ProxyEndpoint[]>;
  proxyLibrary():Promise<ProxyEndpoint[]>;
  changeProxyLibrary(endpoint:ProxyEndpoint,action:'remember'|'forget'):Promise<ProxyEndpoint[]>;
  nativeSettings(id:string,section:'extensions'|'siteData'|'loadExtension'|'refreshExtensions'|'extensionStore'|'location'):Promise<void>;
  testDraftProxy(id:string|null,engine:Engine,proxy:ProxyDraft):Promise<ProxyResult>;
  testProxy(id: string,route?:'active'|'standby'): Promise<ProxyResult>;
  list(): Promise<ProfileView[]>;
  create(settings: Settings, options?:CreationOptions): Promise<string>;
  edit(id: string, settings: Settings): Promise<void>;
  duplicate(id: string): Promise<string>;
  remove(id: string): Promise<boolean>;
  removeConfirmed(id: string): Promise<boolean>;
  /** Instrumented opening used by existing laboratory clients. */
  open(id: string): Promise<void>;
  openLaboratory(id:string):Promise<void>;
  openNormal(id:string):Promise<void>;
  normalInspector(id:string):Promise<string>;
  close(id: string): Promise<void>;
  onChange(callback: () => void): () => void;
}

export type ExtensionChange={id:string;enabled:boolean}|{id:string;reload:true};
export type CookieFormat='protected'|'json'|'netscape'|'base64-json'|'base64-netscape';
