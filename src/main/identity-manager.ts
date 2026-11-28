import { isCatalogSelection } from '../shared/local-webgl-catalog';
import type { Session, WebContents } from 'electron';
import { assertRouteCompatible, nativeRtcPolicy, contentHeader, validateIdentity, type IdentitySnapshot } from '../shared/identity';
import { validateRegionalLocale } from '../shared/regional';
import type { ProfileStore } from './profile-store';

interface HeaderState {
  requested: string | null;
  observed: string | null;
  observedNavigation: boolean;
}

export class IdentityManager {
  private readonly headers = new WeakMap<Session, HeaderState>();
  constructor(private readonly store: ProfileStore) {}

  save(id: string, input: unknown, session?: Session) {
    const settings = validateIdentity(input);
    if (settings.localWebgl && !isCatalogSelection(settings.localWebgl)) throw Error('Seleção ausente do catálogo WebGL local.');
    if (this.store.get(id).engine === 'privacy160') validateRegionalLocale(settings);
    else if (settings.mode === 'manual' && (settings.protectedPorts?.length || settings.webRTC === 'altered')) throw new Error('A proteção de portas e o modo WebRTC Alterado exigem o Chromium 160.');
    else if (settings.graphicsPreset || settings.localWebgl) throw new Error('O catálogo de referências gráficas exige o Chromium 160.');
    else if (settings.mode === 'manual' && (settings.scriptFonts || settings.requireNativeIdentity || settings.restrictRangeRects || settings.clientRectsNoise || settings.rtcRelay || settings.virtualCameras !== undefined || settings.uiLanguage || settings.webRTC==='blocked' || settings.fallbackEncoding || settings.fullUserAgent || settings.sansFamily || settings.blockLocalNetwork || settings.blockThirdPartyCookies || settings.maskWebgl || settings.nativeWebglInfo || settings.ipRegion || settings.dns || settings.launchFlags || settings.noise?.length || settings.geolocation || settings.dnt!==undefined || settings.titleFromProfile || settings.startupPages)) throw new Error('Estes controles exigem o Chromium 160.');
    else if (settings.mode === 'manual' && settings.restrictions?.length) throw new Error('As restrições de APIs exigem o Chromium 160.');
    else if (settings.mode === 'manual' && settings.fonts) throw new Error('A redução de fontes locais exige o Chromium 160.');
    else if (settings.mode === 'manual' && settings.graphics) throw new Error('A redução de informações gráficas exige o Chromium 160.');
    else if (settings.mode === 'manual' && settings.hardware) throw new Error('A restrição de hardware exige o Chromium 160.');
    else if (settings.mode === 'manual' && settings.display) throw new Error('A configuração de tela exige o Chromium 160.');
    // A closed profile can await its route. Both launch paths require it before browsing.
    if (this.store.identity(id).proxied) assertRouteCompatible(settings, true);
    this.store.saveIdentity(id, settings);
    if (session) this.configureHeaders(session, contentHeader(settings));
  }

  private configureHeaders(session: Session, requested: string | null): HeaderState {
    const previous = this.headers.get(session);
    if (previous) {
      if (previous.requested !== requested) {
        previous.requested = requested;
        previous.observed = null;
        previous.observedNavigation = false;
      }
      return previous;
    }
    const state: HeaderState = { requested, observed: null, observedNavigation: false };
    const filter = { urls: ['https://*/*'] };
    session.webRequest.onBeforeSendHeaders(filter, (request, reply) => {
      if (!state.requested || request.webContentsId == null) return reply({});
      const headers = request.requestHeaders;
      const key = Object.keys(headers).find(k => k.toLowerCase() === 'accept-language') ?? 'Accept-Language';
      headers[key] = state.requested;
      reply({ requestHeaders: headers });
    });
    session.webRequest.onSendHeaders(filter, request => {
      if (request.resourceType !== 'mainFrame' || request.webContentsId == null) return;
      const key = Object.keys(request.requestHeaders).find(k => k.toLowerCase() === 'accept-language');
      state.observed = key ? request.requestHeaders[key] : null;
      state.observedNavigation = true;
    });
    this.headers.set(session, state);
    return state;
  }

  prepare(id: string, session: Session) {
    const { requested, proxied } = this.store.identity(id);
    if (requested.mode === 'manual' && requested.pinnedVersion && requested.pinnedVersion !== process.versions.chrome)
      throw Error('O perfil exige Chromium '+requested.pinnedVersion+'. Versão executada: '+process.versions.chrome+'.');
    assertRouteCompatible(requested, proxied);
    const requestedHeader = contentHeader(requested);
    const headers = this.configureHeaders(session, requestedHeader);
    return {
      apply(page: WebContents) {
        const policy=nativeRtcPolicy(requested.mode==='manual'?requested.webRTC:'inherit',proxied);
        if(policy!=='inherit')page.setWebRTCIPHandlingPolicy(policy);
      },
      snapshot(page: WebContents): IdentitySnapshot {
        return { requested, proxied, requestedHeader, observedHeader: headers.observed,
          observedNavigation: headers.observedNavigation, rtcPolicy: page.getWebRTCIPHandlingPolicy() };
      }
    };
  }
}
