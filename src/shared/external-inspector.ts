import type { IdentitySettings } from './identity';

export interface CheckerVisit {
  origin:string;
  startedAt:string;
  http:number|null;
  state:'abrindo'|'documento carregado'|'erro HTTP'|'falha de navegação'|'redirecionado'|'renderizador encerrou'|'aba fechada';
}

export interface ExternalMeasurement {
  launchControl?: { pipe:boolean; tcp:boolean; headless:boolean; enableAutomation:boolean; webdriver:boolean };
  ipRegion?: {observer:string;zone:string|null;position:boolean;at:string;language?:string};
  fallbackEncoding?:string;
  htmlSample?:{encoding:string;text:string};
  uiLocale?:{language:string;title:string};
  sansFamily?:string;
  cookieControls?:number;
  dns?: {mode:string;custom:boolean};
  receivedDnt?: string|null;
  previousReadback?: import('./observation').Observation['readback'];
  noiseAtStartup?: Record<import('./identity').NoiseSurface, boolean>;
  media?: import('./media').MediaPolicy;
  runtime?: import('./browser-identity').EngineRead;
  nativeIdentity?:{version:string;platform:string;token:string;fields:string[]};
  initialHeaders?: import('./browser-identity').HeadersRead;
  fontsAtStartup?: 'reduced' | 'automatic';
  fontsSelectionConfirmed?: boolean;
  appliedDisplay?: import('./display').AppliedDisplay;
  engine: 'privacy160';
  version: string;
  profileId: string;
  source: 'inspector-loopback';
  requested: IdentitySettings;
  graphicsAtStartup: import('./gpu-capabilities').ResolvedGraphicsPreset;
  observedLanguage: string | null;
  peerConnectionBlocked?:boolean;
  observedRTC: string | null;
  rtcRoute?: string;
}
