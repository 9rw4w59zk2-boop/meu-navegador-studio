/**
 * After Chromium has already launched, identity checks (Tela:/Fontes:/WebRTC:…) must not
 * kill the window. Closing on those failures is what the user sees as "abre e fecha".
 * An unapplied mandatory permission is also a reason to stop before navigation.
 */
export function keepChromiumAfterLaunchFailure(
  cause: unknown,
  opts: { launched: boolean; closing?: boolean; browserUnavailable?: boolean }
): boolean {
  if (!opts.launched || opts.closing || opts.browserUnavailable) return false;
  if (cause && typeof cause === 'object') {
    const code=(cause as {code?:string}).code;
    if(code==='STUDIO_BROWSER_UNAVAILABLE' || code==='STUDIO_PERMISSION_REQUIRED')return false;
  }
  return true;
}

/** Keep the real Chromium startup cause visible instead of an opaque fallback. */
export function startupFailureDetail(cause:unknown,proxyMessages:readonly string[]=[]):string{
  if(cause && typeof cause==='object' && (cause as {code?:string}).code==='STUDIO_BROWSER_UNAVAILABLE' &&
      typeof (cause as {message?:unknown}).message==='string')
    return (cause as {message:string}).message;
  if(!(cause instanceof Error))return 'Falha ao iniciar o Chromium 160. Verifique o executável, a rota e o diretório do perfil.';
  const known=proxyMessages.some(message=>message===cause.message) ||
    /^(Abertura normal:|Identidade nativa:|Bloqueio compartilhado:|Versão:|Abas:|O perfil exige Chromium |Mídia:|Fontes:|WebRTC:|Tela:|Hardware:|Identidade regional:|Proxy autenticado|Executável, versão|Janela fechada|Janela sem|Inicialização:)/.test(cause.message);
  if(known)return cause.message;
  if(/ENOENT|no such file/i.test(cause.message))
    return 'Versão: arquivo do motor ausente. '+cause.message.replace(/\s+/g,' ').slice(0,140);
  if(/Target page, context or browser has been closed|Target closed|Browser (has been )?closed|Session closed/i.test(cause.message))
    return 'Janela fechada durante a inicialização. O Chromium encerrou antes da checagem terminar.';
  if(/launchPersistentContext|browserType\.launch/i.test(cause.message) && /timeout|timed out/i.test(cause.message))
    return 'Inicialização: o Chromium 160 abriu, mas o controle Playwright não conectou a tempo. Feche processos chrome.exe órfãos do Lab e tente de novo.';
  if(/Executable doesn't exist|Failed to launch|spawn |chromiumSandbox/i.test(cause.message))
    return 'Versão: não foi possível iniciar o executável do Chromium 160. '+cause.message.replace(/\s+/g,' ').slice(0,140);
  if(/timeout|timed out/i.test(cause.message))
    return 'Inicialização: tempo esgotado antes de concluir a abertura do Chromium 160 (não é o site ao abrir).';
  return 'Falha ao iniciar o Chromium 160: '+cause.message.replace(/\s+/g,' ').slice(0,180);
}
