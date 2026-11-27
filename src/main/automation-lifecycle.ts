import type {BrowserContext} from 'playwright-core';

export type BrowserUnavailableReason='context-closed'|'connection-lost'|'session-replaced'|'cancelled';
const messages:Record<BrowserUnavailableReason,string>={
  'context-closed':'O contexto desta sessão foi fechado; a operação não pode continuar.',
  'connection-lost':'A conexão de controle desta sessão foi perdida. Isso não confirma a saída do processo do Chromium.',
  'session-replaced':'Esta operação pertence a uma abertura anterior do perfil e foi descartada.',
  cancelled:'A abertura ou operação desta sessão foi cancelada.'
};
export class BrowserUnavailableError extends Error {
  readonly code='STUDIO_BROWSER_UNAVAILABLE';
  constructor(readonly reason:BrowserUnavailableReason){super(messages[reason]);this.name='BrowserUnavailableError';}
}
export function isBrowserUnavailableError(error:unknown):error is BrowserUnavailableError {
  return error instanceof BrowserUnavailableError;
}
/** A CDP disconnection is a control-plane observation, never proof of a crash. */
export function contextUnavailableReason(context:BrowserContext):BrowserUnavailableReason|null {
  if(context.browser()?.isConnected()===false)return 'connection-lost';
  if(context.isClosed())return 'context-closed';
  return null;
}
export function assertContextAvailable(context:BrowserContext){
  const reason=contextUnavailableReason(context);
  if(reason)throw new BrowserUnavailableError(reason);
}
