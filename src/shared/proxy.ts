export type StartupRoute = 'manual' | 'failover' | 'alternate' | 'hourly';
export type ProxyScheme = 'http' | 'https' | 'socks5';
export interface ProxyEndpoint { scheme: ProxyScheme; host: string; port: number }
export type CredentialChoice = 'none' | 'prompt' | 'keep';
export interface ProxyView extends ProxyEndpoint { authenticated: boolean; error?: string }
export interface ProxyResult { ip: string; latencyMs: number; authentication?:'accepted'|'notRequired' }

export interface ParsedProxy {username:string|null;scheme:ProxyScheme|null;host:string;port:number;ticket:string|null}
export type ProxyAuth = CredentialChoice | {ticket:string};
export interface DraftRoute {endpoint:ProxyEndpoint;auth:ProxyAuth}
export interface ProxyDraft {standby?:DraftRoute;startupRoute?:StartupRoute;endpoint:ProxyEndpoint|null;auth:ProxyAuth;observer:string|null;rotation:string|null}
