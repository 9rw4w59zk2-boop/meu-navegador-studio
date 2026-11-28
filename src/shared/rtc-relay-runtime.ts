import type {RtcRelay} from './rtc-relay';

/** Executed in the MAIN world at document_start by a profile-local extension.
 * This is a WebRTC standard TURN relay config, not arbitrary IP spoofing.
 */
export function installRtcRelay(config: RtcRelay): void {
  const scope=globalThis as typeof globalThis & {webkitRTCPeerConnection?:typeof RTCPeerConnection};
  const Native=scope.RTCPeerConnection;
  if (typeof Native !== 'function') return;
  // Chromium treats turns:host as TCP/TLS on port 5349. Plain turn:
  // without an explicit TCP transport would request UDP.
  const tls=config.endpoint.startsWith('turns:');
  const base=config.endpoint.split('?')[0];
  const defaultPort=tls?':5349':':3478';
  const names=[base];
  if(base.endsWith(defaultPort)) names.push(base.slice(0,-defaultPort.length));
  const allowed=new Set(names.flatMap(name=>tls?[name,name+'?transport=tcp']:[name+'?transport=tcp']));
  function forced(original:RTCConfiguration | undefined): RTCConfiguration {
    // Only use credentials supplied by this document for this exact server.
    // With no match ICE must fail closed, including on setConfiguration.
    const servers = (original?.iceServers ?? []).filter(server =>
      [server.urls].flat().some(url => typeof url === 'string' && allowed.has(url.toLowerCase()))
    ).map(server => ({...server,urls:config.endpoint}));
    return {...original,iceServers:servers,iceTransportPolicy:'relay'};
  }
  const originalSet=Native.prototype.setConfiguration;
  if (typeof originalSet==='function') {
    Object.defineProperty(Native.prototype,'setConfiguration',{
      configurable:true,writable:true,value:function(this:RTCPeerConnection,requested:RTCConfiguration){
        return originalSet.call(this,forced(requested));
      }
    });
  }
  const Wrapped=new Proxy(Native,{
    construct(target,args,newTarget){
      const params=[forced(args[0] as RTCConfiguration|undefined),...args.slice(1)];
      return Reflect.construct(target,params,newTarget);
    }
  });
  Object.defineProperty(scope,'RTCPeerConnection',{configurable:true,writable:true,value:Wrapped});
  if (scope.webkitRTCPeerConnection===Native)
    Object.defineProperty(scope,'webkitRTCPeerConnection',{configurable:true,writable:true,value:Wrapped});
}
