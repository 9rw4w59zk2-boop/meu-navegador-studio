import type {ExtensionReview} from './extension-review';
import type {BackupCheck} from './backup-check';
import type { ProfilesAPI } from './profiles';
import type { PackageCheck } from './engine-package';
import type { EngineInventory } from './engine-inventory';

export type CompatibilityRtc = {mode:'inherit'|'default'|'blocked';source?:never} | {mode:'proxyOnly';source:string};
export const channels = { runtime: 'desktop:runtime', open: 'desktop:open-https', recovery:'desktop:recovery', compatibilityEngine:'desktop:compatibility-engine',managedPackage:'desktop:managed-package', engineInventory:'desktop:engine-inventory', verifyEnginePackage:'desktop:verify-engine-package', downloadEnginePackage:'desktop:download-engine-package', engineDownloadProgress:'desktop:engine-download-progress', cancelEngineDownload:'desktop:cancel-engine-download', reviewExtension:'desktop:review-extension', verifyBackup:'desktop:verify-backup', exportReferenceCatalog:'desktop:export-reference-catalog' } as const;
export interface Runtime {
  app: string;
  electron: string;
  chromium: string;
  privacy160: string | null;
  node: string;
  generatorLimits: {cpu:number[];memory:number[]};
}
export type OpenResult = { ok: true } | { ok: false; message: string };
export interface Desktop {
  checkFingerprintCatalog(engine:string,workspace?:'normal'|'advanced'):Promise<import('./fingerprint-pool').PoolResult>;
  exportFingerprintReport(workspace:'normal'|'advanced'):Promise<boolean>;
  exportIdentityComparison():Promise<boolean>;
  importIncognitonCsv():Promise<{created:number;updated:number;skipped:number;fingerprintsAssigned:number;unmapped:string[];failed:number;errors:string[]}|null>;
  studio: import('./studio').StudioAPI;
  workspace: import('./workspace').WorkspaceAPI;
  advanced: import('./workspace').AdvancedAPI;
  privacyPresetSources: {
    list(): Promise<{id:string; name:string}[]>;
    getIdentity: ProfilesAPI['getIdentity'];
    getMedia: ProfilesAPI['getMedia'];
  };
  advancedProfiles: ProfilesAPI;
  advancedCompatibilityEngine: Desktop['compatibilityEngine'];
  profiles: ProfilesAPI;
  runtime(): Promise<Runtime>;
  compatibilityEngine(action:'status'|'install'|'installFrom'|'repair'|'import'|'cancel'|'discardDownload'|'remove'|'create'|'open'|'close'|'setPrecision'|'inspect'|'setMetadata'|'setRtc',input?:string|{name:string;home:string;catalog?:import('./fingerprint-pool').CatalogChoice;restricted?:boolean;fullUserAgent?:boolean;maskWebgl?:boolean;rtc?:CompatibilityRtc}|{id:string;rtc:CompatibilityRtc}|{id:string;fullUserAgent:boolean}|{id:string;maskWebgl:boolean},releaseId?:string):Promise<{name:string;version:string;supportsMetadata:boolean;supportsRtcBlock:boolean;routes:{id:string;name:string}[];downloadable:boolean;downloadOrigin:string|null;sha256:string;packageBytes:number;partialBytes:number;installed:boolean;incomplete?:boolean;busy:boolean;profiles:{id:string;name:string;home:string;catalogReference?:string;open:boolean;restricted:boolean;fullUserAgent:boolean;maskWebgl:boolean;rtc:CompatibilityRtc;routeError?:string}[]}>;
  managedPackage(action?:'install'|'remove'|'file'):Promise<{name:string;installed:boolean}>;
  engineInventory(): Promise<EngineInventory>;
  verifyEnginePackage(expected: string): Promise<PackageCheck | null>;
  downloadEnginePackage(url:string,expected:string): Promise<PackageCheck | null>;
  onEngineDownloadProgress(callback:(bytes:number,total:number|null,releaseId?:string)=>void):()=>void;
  cancelEngineDownload(): Promise<void>;
  reviewExtension(): Promise<ExtensionReview|null>;
  verifyBackup(): Promise<BackupCheck|null>;
  exportReferenceCatalog(json:string): Promise<boolean>;
  recovery(): Promise<void>;
  openHttps(address: string): Promise<OpenResult>;
}
