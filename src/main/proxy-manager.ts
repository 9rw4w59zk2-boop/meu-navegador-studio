import { net, safeStorage, type AuthInfo, type BrowserWindow, type Session } from 'electron';
import { isIP } from 'node:net';
import type { CredentialChoice, ProxyEndpoint, ProxyResult } from '../shared/proxy';
import { httpsAddress } from '../shared/address';
import { browsingSession, readyProfileRoutes } from './navigation';
import { ProfileStore } from './profile-store';
import { observerOrigin } from './agent-observer';
import { type Credentials, seal } from './proxy-credentials';

type Route = { endpoint: ProxyEndpoint; secret: Buffer | null };
type Reply = (username?: string, password?: string) => void;

import {endpointOf} from './proxy-endpoint';
export {endpointOf} from './proxy-endpoint';
const uri = (e: ProxyEndpoint) => e.scheme + '://' + e.host + ':' + e.port;
const networkError = 'Falha de conexão pelo proxy. Verifique endereço, porta e disponibilidade.';
const authError = 'Autenticação do proxy recusada ou indisponível.';
const proxyFailure = /ERR_(?:PROXY|TUNNEL|SOCKS|NO_SUPPORTED_PROXIES|INVALID_AUTH_CREDENTIALS)/;

export class ProxyManager {
  private readonly preparing = new Map<string, Promise<void>>();
  private readonly active = new Map<string, Route | null>();
  private readonly errors = new Map<string, string>();
  private readonly verified = new Set<string>();
  constructor(private readonly store: ProfileStore, private readonly changed: () => void) {}

  views() {
    const views = this.store.proxyViews();
    for (const [id, view] of views){
      view.error = this.errors.get(id);
      view.health = view.error?'failed':this.verified.has(id)?'ok':'untested';
    }
    return views;
  }
  forget(id: string) { this.active.delete(id); this.errors.delete(id); this.verified.delete(id); }
  markTest(id:string,success:boolean){
    if(success)this.verified.add(id);else this.verified.delete(id);
    this.changed();
  }

  status(id: string, error?: string) {
    if (this.errors.get(id) === error) return;
    if (error){this.errors.set(id, error);this.verified.delete(id);}
    else this.errors.delete(id);
    this.changed();
  }

  private async apply(id: string, ses: Session, route: Route | null) {
    readyProfileRoutes.delete(ses);
    this.active.delete(id);
    try {
      await ses.closeAllConnections();
      await ses.clearAuthCache();
      const observer = route ? await observerOrigin().catch(() => '') : '';
      await ses.setProxy(route ? { mode: 'fixed_servers', proxyRules: uri(route.endpoint), proxyBypassRules: ['<-loopback>',observer].filter(Boolean).join(';') }
        : { mode: 'direct' });
      await ses.closeAllConnections();
      this.active.set(id, route);
      ses.webRequest.onErrorOccurred(details => {
        if (route && proxyFailure.test(details.error)) this.status(id, networkError);
      });
      readyProfileRoutes.add(ses);
    } catch {
      this.status(id, networkError);
      throw new Error('Não foi possível aplicar a rota. A navegação foi bloqueada.');
    }
  }

  async prepare(id: string, ses: Session) {
    if (this.active.has(id) && readyProfileRoutes.has(ses)) return;
    const pending = this.preparing.get(id);
    if (pending) return pending;
    const saved = this.store.readProxy(id);
    const ready = this.apply(id, ses, saved && { endpoint: endpointOf(saved.endpoint), secret: saved.secret })
      .finally(() => this.preparing.delete(id));
    this.preparing.set(id, ready);
    await ready;
  }

  async prepareRoute(id:string|null,external:boolean,value:unknown,choice:CredentialChoice,
    prompt:(endpoint:string)=>Promise<Credentials|null>) {
    const endpoint = value === null ? null : endpointOf(value);
    if (!['none', 'prompt', 'keep'].includes(choice) || (choice !== 'none' && (!endpoint || endpoint.scheme === 'socks5' && !external)))
      throw new Error('Autenticação incompatível com o proxy.');
    let secret: Buffer | null = null;
    if (endpoint && choice === 'keep') {
      const old = id && this.store.readProxy(id);
      if (!old || !old.secret || uri(endpointOf(old.endpoint)) !== uri(endpoint))
        throw new Error('Informe as credenciais do novo servidor.');
      secret = old.secret;
    }
    if (endpoint && choice === 'prompt') {
      const entered = await prompt(uri(endpoint));
      if (!entered) return null;
      if(external && endpoint.scheme==='socks5' && (!entered.password || Buffer.byteLength(entered.username)>255 || Buffer.byteLength(entered.password)>255))
        throw new Error('O SOCKS5 exige usuário e senha de 1 a 255 bytes UTF-8.');
      if(external && endpoint.scheme!=='socks5' && entered.username.includes(':'))
        throw new Error('O usuário de autenticação Basic não pode conter dois-pontos.');
      try { secret = await seal(entered); } catch { throw new Error('O Windows não conseguiu proteger as credenciais.'); }
    }
    return {endpoint,secret};
  }

  async save(id:string,value:unknown,choice:CredentialChoice,prompt:(endpoint:string)=>Promise<Credentials|null>){
    const external=this.store.get(id).engine==='privacy160';
    const route=await this.prepareRoute(id,external,value,choice,prompt);
    if(!route)return false;
    const {endpoint,secret}=route;
    this.verified.delete(id);
    if (external) {
      this.store.writeProxy(id, endpoint, secret);
      this.status(id);
      this.changed();
      return true;
    }
    const ses = browsingSession(this.store.partition(id));
    readyProfileRoutes.delete(ses);
    this.active.delete(id);
    // Commit the intended route first. If installation fails, retry the same route on next open.
    this.store.writeProxy(id, endpoint, secret);
    this.changed();
    await this.apply(id, ses, endpoint ? { endpoint, secret } : null);
    this.status(id);
    return true;
  }

  private async respond(id: string, info: AuthInfo, first: boolean, reply: Reply) {
    const route = this.active.get(id);
    const endpoint = route?.endpoint;
    if (!info.isProxy || !endpoint || endpoint.scheme === 'socks5' ||
        info.host.toLowerCase().replace(/^\[|\]$/g, '') !== endpoint.host.replace(/^\[|\]$/g, '') ||
        info.port !== endpoint.port) { reply(); return; }
    if (!first || !route.secret) { this.status(id, authError); reply(); return; }
    try {
      const { result } = await safeStorage.decryptStringAsync(route.secret);
      const credentials: Credentials = JSON.parse(result);
      if (this.active.get(id) !== route) { reply(); return; }
      reply(credentials.username, credentials.password);
    } catch { this.status(id, authError); reply(); }
  }

  attach(id: string, guest: BrowserWindow) {
    if (!this.active.get(id)) return;
    guest.webContents.on('login', (event, details, info, reply) => {
      if (!info.isProxy) return;
      event.preventDefault();
      void this.respond(id, info, details.firstAuthAttempt, reply);
    });
  }

  async test(id: string): Promise<ProxyResult> {
    const saved = this.store.readProxy(id);
    if (!saved) throw new Error('Configure um proxy antes de testar.');
    const ses = browsingSession(this.store.partition(id));
    await this.prepare(id, ses);
    const url = httpsAddress(process.env.MEU_NAVEGADOR_IP_ENDPOINT ?? 'https://api64.ipify.org/?format=json');
    if (!url) throw new Error('O observador de IP precisa usar HTTPS.');
    const start = performance.now();
    try {
      const endpoint = endpointOf(saved.endpoint);
      const prefix = { http: 'PROXY', https: 'HTTPS', socks5: 'SOCKS5' }[endpoint.scheme];
      if ((await ses.resolveProxy(url.href)) !== prefix + ' ' + endpoint.host + ':' + endpoint.port)
        throw new Error('Rota de diagnóstico divergente. O envio foi bloqueado.');
      // Unique URL prevents a cached observation. Cookies are not attached.
      url.searchParams.set('_probe', String(Date.now()));
      const ip = await new Promise<string>((resolve, reject) => {
        const request = net.request({ session: ses, url: url.href, redirect: 'error', useSessionCookies: false });
        const fail = (message: string) => { clearTimeout(timer); reject(new Error(message)); request.abort(); };
        const timer = setTimeout(() => fail('Tempo limite ao testar o proxy.'), 12000);
        let attempted = false;
        let authenticationRefused = false;
        request.on('login', (info, reply) => {
          void this.respond(id, info, !attempted, (username, password) => {
            authenticationRefused = info.isProxy && username === undefined;
            if (username === undefined) reply();
            else reply(username, password);
          });
          attempted = true;
        });
        request.on('error', () => { clearTimeout(timer); reject(new Error(authenticationRefused ? authError : networkError)); });
        request.on('response', response => {
          if (response.statusCode !== 200) { fail(response.statusCode === 407 ? authError : 'O observador de IP recusou a consulta.'); return; }
          let body = '';
          response.on('error', () => fail(networkError));
          response.on('aborted', () => fail(networkError));
          response.on('data', chunk => {
            body += chunk.toString();
            if (body.length > 2048) fail('Resposta do observador inválida.');
          });
          response.on('end', () => {
            clearTimeout(timer);
            try {
              const ip = JSON.parse(body).ip;
              if (typeof ip !== 'string' || !isIP(ip)) throw new Error();
              resolve(ip);
            } catch { reject(new Error('Resposta do observador sem IP válido.')); }
          });
        });
        request.end();
      });
      this.status(id);
      this.markTest(id,true);
      return { ip, latencyMs: Math.round(performance.now() - start) };
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : networkError;
      this.status(id, message);
      throw new Error(message);
    }
  }
}
