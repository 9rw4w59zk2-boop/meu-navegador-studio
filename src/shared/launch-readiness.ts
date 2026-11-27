import type {IdentitySettings} from './identity';
import type {MediaPolicy} from './media';
import type {StartupRoute} from './proxy';

/** Configuration-only explanation of the existing normal-launch restrictions.
 * Does not change policies or authorize a launch. The main process still checks
 * storage, engine, route and process state at the time of opening. */
export function normalPolicyNeeds(identity:IdentitySettings,media:MediaPolicy,route:StartupRoute|string):string[]{
  const needs:string[]=[];
  if(!['manual','failover','alternate','hourly'].includes(route))needs.push('sondagem e seleção automática do proxy');
  if(identity.mode==='manual'){
    if(identity.geolocation==='allow' && !identity.locationOrigins?.length)needs.push('permissão global de localização');
    if(identity.ipRegion?.location)needs.push('coordenadas do site pela rota');
    if(identity.requireNativeIdentity && identity.launchFlags?.includes('--restore-last-session'))
      needs.push('verificação inicial com restauração nativa de sessão');
    if(identity.dnt!==undefined || identity.blockThirdPartyCookies)
      needs.push('preferências gerenciadas do Chromium');
  }
  return needs;
}
