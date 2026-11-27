// Signaling stays in memory. SDP and ICE credentials are never part of the report.
type CandidateReading = {type:string; protocol:string; address:string|null; port:number|null; relayProtocol:string|null};
function candidate(value:{candidateType:string; protocol:string; address?:string; port?:number; relayProtocol?:string}): CandidateReading {
  return {type:value.candidateType, protocol:value.protocol, address:value.address ?? null,
    port:value.port ?? null, relayProtocol:value.relayProtocol ?? null};
}
export class RtcPeer {
  readonly pc: RTCPeerConnection;
  channel?: RTCDataChannel;
  private candidates: CandidateReading[] = [];
  private pending: RTCIceCandidateInit[] = [];
  private errors: number[] = [];
  private lastEcho = '';
  private received = 0;
  private sent = 0;
  private messages = 0;
  constructor(config:RTCConfiguration, echo:boolean) {
    this.pc=new RTCPeerConnection(config);
    this.pc.onicecandidate=e=>{if(e.candidate) {
      const c=e.candidate;
      this.pending.push(c.toJSON());
      if(this.candidates.length<64)this.candidates.push({type:c.type ?? '',protocol:c.protocol ?? '',address:c.address,port:c.port,relayProtocol:null});
    }};
    this.pc.onicecandidateerror=e=>{if(this.errors.length<32)this.errors.push(e.errorCode)};
    if(echo)this.pc.ondatachannel=e=>this.attach(e.channel,true);
    else this.attach(this.pc.createDataChannel('diagnostico'),false);
  }
  private attach(ch:RTCDataChannel,echo:boolean) {
    this.channel=ch;
    ch.onmessage=e=>{
      if(typeof e.data!=='string'||e.data.length>128)return;
      this.messages++;this.received+=new TextEncoder().encode(e.data).length;
      if(echo){ch.send(e.data);this.sent+=new TextEncoder().encode(e.data).length;}
      else this.lastEcho=e.data;
    };
  }
  private async until(check:()=>boolean,ms:number) {
    const end=performance.now()+ms;
    while(!check() && this.pc.signalingState!=='closed' && performance.now()<end)
      await new Promise(r=>setTimeout(r,40));
    return check();
  }
  private async local(desc:RTCSessionDescriptionInit) {
    this.pending=[];
    await this.pc.setLocalDescription(desc);
    await this.until(()=>this.pc.iceGatheringState==='complete',2600);
    // These candidates are already embedded in the local SDP snapshot.
    this.pending=[];
    return this.pc.localDescription!.toJSON() as RTCSessionDescriptionInit;
  }
  drain(){return this.pending.splice(0);}
  async receive(candidates:RTCIceCandidateInit[]){
    for(const c of candidates)await this.pc.addIceCandidate(c);
  }
  async offer(restart=false) {
    if(restart)this.pc.restartIce();
    return this.local(await this.pc.createOffer({iceRestart:restart}));
  }
  async answer(offer:RTCSessionDescriptionInit) {
    await this.pc.setRemoteDescription(offer);
    return this.local(await this.pc.createAnswer());
  }
  accept(answer:RTCSessionDescriptionInit){return this.pc.setRemoteDescription(answer);}
  async exchange(ms=5000) {
    if(!await this.until(()=>this.channel?.readyState==='open',ms))return false;
    const challenge='rtc-'+crypto.randomUUID();
    this.channel!.send(challenge);
    this.sent+=challenge.length;
    return this.until(()=>this.lastEcho===challenge,ms);
  }
  async stats(){
    const stats=await this.pc.getStats();
    const transport=Array.from(stats.values()).find(v=>v.type==='transport');
    const pair=transport?.selectedCandidatePairId ? stats.get(transport.selectedCandidatePairId) : undefined;
    const local=pair && stats.get(pair.localCandidateId),remote=pair && stats.get(pair.remoteCandidateId);
    return {connection:this.pc.connectionState,ice:this.pc.iceConnectionState,gathering:this.pc.iceGatheringState,
      dtls:transport?.dtlsState ?? null, channel:this.channel?.readyState ?? null,
      candidates:this.candidates.slice(),errors:this.errors.slice(),sent:this.sent,received:this.received,messages:this.messages,
      selected:pair && local && remote? {local:candidate(local),remote:candidate(remote),
        bytesSent:pair.bytesSent,bytesReceived:pair.bytesReceived,state:pair.state,nominated:pair.nominated}:null};
  }
  close(){this.channel?.close();this.pc.close();}
}
export type RtcStats = Awaited<ReturnType<RtcPeer['stats']>>;

export async function awaitEcho(exchange:()=>Promise<boolean>,forward:()=>Promise<void>){
  let done=false;
  const response=exchange().then(ok=>({ok}),error=>({ok:false,error})).finally(()=>{done=true});
  while(!done){
    await forward();
    if(!done)await new Promise(r=>setTimeout(r,120));
  }
  const result=await response;
  if('error' in result)throw result.error;
  return result.ok;
}
