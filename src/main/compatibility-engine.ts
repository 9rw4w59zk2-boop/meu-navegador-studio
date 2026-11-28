import {useEngine,maintainEngine} from './engine-usage';
import type {CompatibilityRtc} from '../shared/bridge';
import {nativeRtcPolicy} from '../shared/identity';
import {profileProxyBridge,type ProfileBridge} from './profile-proxy-bridge';
import {unseal} from './proxy-credentials';
import {join,dirname} from 'node:path';
import {mkdir,readFile,readdir,rm,realpath,lstat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createReadStream,existsSync} from 'node:fs';
import {legacyVersionFor, prepareLegacyCopy, previousCompatibilityKeys} from './legacy-chromium-profile';
import {resumePackage,validateSource} from './engine-download.mjs';
import privacy160 from '../../resources/engine-packages/privacy160-releases.json';
import {ManagedPackages,type Release} from './managed-packages';
import {ensureIdle,nativeProfilePath,normalBrowser,type NormalBrowser} from './normal-browser';
import {serveNormalInspector} from './normal-inspector';
import {resolveGraphicsPreset} from '../shared/gpu-capabilities';
import {ProfileStore,profileId} from './profile-store';

type BrowserRelease=Release & {version:string;executable:string;webglMetadata?:boolean;url?:string};
export const compatibilityCatalog:readonly BrowserRelease[]=privacy160;
export const defaultCompatibilityId=privacy160[0].id;
const restrictions=[
  '--force-fieldtrials=PermissionsKillSwitch/Profile/',
  '--force-fieldtrial-params=PermissionsKillSwitch.Profile:VideoCapture/blocked/AudioCapture/blocked/Geolocation/blocked/GeolocationApproximate/blocked'
];
type CompatibilityPool={operation?:Promise<void>;owner?:CompatibilityEngine;instances:Set<CompatibilityEngine>};
const compatibilityPools=new Map<string,CompatibilityPool>();
export class CompatibilityEngine {
  private readonly pool:CompatibilityPool;
  private readonly manager:ManagedPackages;
  private readonly routeErrors=new Map<string,string>();
  private readonly windows=new Map<string,NormalBrowser>();
  private readonly inspectors=new Map<string,Awaited<ReturnType<typeof serveNormalInspector>>>();
  private get supportsMetadata(){return this.release.webglMetadata===true || this.release.id.startsWith('privacy160-');}
  private get supportsRtcBlock(){return this.release.id.startsWith('privacy160-');}
  private rtcChoice(value:unknown):CompatibilityRtc {
    if(value===undefined)return {mode:'inherit'};
    const choice=value as Partial<CompatibilityRtc>|null;
    if(choice?.mode==='proxyOnly'){
      const source=profileId(choice.source);
      if(!this.store.readProxy(source))throw Error('Escolha um perfil com proxy ativo.');
      return {mode:'proxyOnly',source};
    }
    if(choice?.mode==='blocked' && !this.supportsRtcBlock)throw Error('Este pacote não oferece bloqueio nativo de conexões WebRTC.');
    if(choice?.mode==='inherit'||choice?.mode==='default'||choice?.mode==='blocked')return {mode:choice.mode};
    throw Error('Modo WebRTC inválido.');
  }
  private currentOperation?:Promise<void>;
  private get busy(){return !!this.pool.operation;}
  private stopping=false;
  private current?:AbortController;
  constructor(private readonly userData:string,private readonly store:ProfileStore,private readonly release:BrowserRelease=privacy160[0],private readonly engineData=userData,private readonly changed:()=>void=()=>{}){
    this.manager=new ManagedPackages(join(engineData,'managed-engines'),'',release);
    const key=join(engineData,release.id).toLowerCase();
    const shared=compatibilityPools.get(key)??{instances:new Set<CompatibilityEngine>()};
    this.pool=shared;shared.instances.add(this);compatibilityPools.set(key,shared);
  }
  runningCount(){return this.windows.size;}
  private get restrictedRelease(){return this.release.id+'-private';}
  private get binary(){return join(this.engineData,'managed-engines',this.release.id,this.release.executable);}
  get inventoryComponent(){
    return {name:this.release.name,file:this.binary,expected:this.release.version};
  }
  private async profileDirectory(id:string,versionKey:string){
    const root=await realpath(this.userData);
    let dir=root;
    for(const part of ['compatibility-profiles',versionKey,profileId(id)]){
      dir=join(dir,part);
      try{await mkdir(dir);}catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e;}
      const status=await lstat(dir);
      if(!status.isDirectory()||status.isSymbolicLink())throw Error('Diretório de perfil redirecionado.');
    }
    return dir;
  }
  private profiles(){
    const own=[this.release.id,this.restrictedRelease];
    const previousPackages=compatibilityCatalog.filter(r=>r.id!==defaultCompatibilityId);
    return [...own,...previousCompatibilityKeys].flatMap(key=>this.store.compatibilityProfiles(key).filter(profile=>{
      if(own.includes(key))return true;
      // A migrated copy may have accumulated new cookies and history since 0.4.9.
      // Route that UUID to its existing package instead of copying the old source again.
      const suffix=key.endsWith('-private')?'-private':'';
      const existing=previousPackages.find(r=>existsSync(join(this.userData,'compatibility-profiles',r.id+suffix,profileId(profile.id))));
      return this.release.id===(existing?.id??defaultCompatibilityId);
    }).map(profile=>({
      ...profile,key,restricted:key.endsWith('-private'),open:this.windows.has(profile.id),routeError:this.routeErrors.get(profile.id)
    })));
  }
  private get cacheFile(){return join(this.engineData,'managed-engines','.download-'+this.release.sha+'.partial');}
  private async source(){
    if(this.release.url)return this.release.url;
    // Operators may configure the approved distribution directory after packaging.
    const file=join(__dirname,'../resources/engine-packages/distribution.json');
    const config=JSON.parse(await readFile(file,'utf8').catch((e:NodeJS.ErrnoException)=>{
      if(e.code==='ENOENT')return '{}';throw e;
    }));
    if(!config.httpsBase)return undefined;
    const {url}=validateSource(config.httpsBase,this.release.sha);
    if(!url.pathname.endsWith('/'))throw Error('A base de distribuição precisa terminar com /.');
    return new URL(this.release.file,url).href;
  }
  async status(){
    const source=await this.source();
    return {...await this.manager.status(true),version:this.release.version,downloadable:!!source,downloadOrigin:source?new URL(source).origin:null,sha256:this.release.sha,packageBytes:this.release.bytes,partialBytes:await lstat(this.cacheFile).then(s=>s.isFile()?s.size:0,(e:NodeJS.ErrnoException)=>{if(e.code!=='ENOENT')throw e;return 0;}),busy:this.busy,
      supportsMetadata:this.supportsMetadata,supportsRtcBlock:this.supportsRtcBlock,routes:this.store.compatibilityRoutes(),profiles:this.profiles()};
  }
  cancel(){this.pool.owner?.current?.abort();}
  async run(action:unknown,input:unknown,progress:(n:number,total:number|null)=>void,selected?:string){
    if(action==='status')return this.status();
    if(action==='cancel'){this.cancel();return this.status();}
    const profileAction=['create','open','close','setPrecision','setMetadata','setRtc','inspect'].includes(String(action));
    while(this.pool.operation && profileAction && !this.stopping)await this.pool.operation;
    if(this.stopping)throw Error('O gerenciador está encerrando.');
    if(this.pool.operation)throw Error('Aguarde a operação do motor.');
    let finish!:()=>void;
    this.currentOperation=new Promise<void>(resolve=>{finish=resolve;});
    this.pool.operation=this.currentOperation;this.pool.owner=this;
    let releaseMaintenance:(()=>void)|undefined;
    try{
      if(['repair','remove','install','installFrom','import'].includes(String(action)))releaseMaintenance=maintainEngine(this.binary);
      if(action==='discardDownload'){
        const root=await realpath(join(this.engineData,'managed-engines'));
        const file=join(root,'.download-'+this.release.sha+'.partial');
        if(root!==join(await realpath(this.engineData),'managed-engines'))throw Error('Cache redirecionado.');
        const entry=await lstat(file);
        if(!entry.isFile() || entry.nlink!==1 || await realpath(file)!==file)throw Error('Cache inesperado.');
        await rm(file);
      }else if(action==='import'&&selected){await this.manager.change('install',selected);}
      else if(action==='repair' && selected){
        if([...this.pool.instances].some(instance=>instance.windows.size))throw Error('Feche os perfis deste motor nos dois modos antes de reparar.');
        for(const profile of this.profiles())await ensureIdle(this.binary,join(this.userData,'compatibility-profiles',profile.key,profileId(profile.id)));
        await this.manager.change('repair',selected);
      }else if(action==='install'||action==='installFrom'){
        this.current=new AbortController();
        try{
          if(!(await this.manager.status()).installed){
            const source=action==='installFrom' && typeof input==='string'?input:await this.source();
            if(!source)throw Error('Informe o endereço HTTPS autorizado deste pacote ou importe o ZIP verificado.');
            const root=await realpath(join(this.engineData,'managed-engines'));
            if(root!==join(await realpath(this.engineData),'managed-engines'))throw Error('Pasta do gerenciador redirecionada.');
            const cache=join(root,'.download-'+this.release.sha+'.partial');
            await resumePackage(source,this.release.sha,cache,{size:this.release.bytes,signal:this.current.signal,onProgress:progress});
            this.current.signal.throwIfAborted();
            await this.manager.change('install',this.cacheFile);
            await rm(this.cacheFile);
          }
        }catch(error){
          if(!this.current.signal.aborted)throw error;
          // The transfer cache belongs to this release and can be resumed on a later launch.
        }finally{this.current=undefined;}
      }else if(action==='remove'){
        if([...this.pool.instances].some(instance=>instance.windows.size))throw Error('Feche os perfis deste motor nos dois modos antes de remover.');
        for(const profile of this.profiles())await ensureIdle(this.binary,join(this.userData,'compatibility-profiles',profile.key,profileId(profile.id)));
        await this.manager.change('remove');
      }else if(action==='create'){
        if(!(await this.manager.status()).installed)throw Error('Instale o motor de compatibilidade primeiro.');
        const data=input as {name?:unknown;home?:unknown;restricted?:unknown;fullUserAgent?:unknown;maskWebgl?:unknown;catalog?:import('../shared/fingerprint-pool').CatalogChoice;rtc?:unknown}|null;
        if(data?.restricted!==undefined&&typeof data.restricted!=='boolean')throw Error('Política inválida.');
        if(data?.fullUserAgent!==undefined && typeof data.fullUserAgent!=='boolean')throw Error('Precisão do User-Agent inválida.');
        if(data?.maskWebgl!==undefined && (typeof data.maskWebgl!=='boolean' || (data.maskWebgl && !this.supportsMetadata)))throw Error('Proteção WebGL indisponível neste pacote.');
        const [receipt]=data?.catalog?await (await import('./catalog-session')).reserveReferences(this.release.id,data.catalog,1):[];
        this.store.newCompatibilityProfile(data?.name,data?.home,data?.restricted?this.restrictedRelease:this.release.id,data?.fullUserAgent===true,data?.maskWebgl===true,this.rtcChoice(data?.rtc),receipt);
      }else if(action==='setRtc'){
        const data=input as {id?:unknown;rtc?:unknown}|null;
        const id=profileId(data?.id);
        if(!data?.rtc || !this.profiles().some(p=>p.id===id))throw Error('Perfil ou política inválidos.');
        if(this.windows.has(id))throw Error('Feche o perfil para alterar o WebRTC.');
        this.store.setCompatibilityRtc(id,this.rtcChoice(data.rtc));
        this.routeErrors.delete(id);
      }else if(action==='setPrecision'){
        const data=input as {id?:unknown;fullUserAgent?:unknown}|null;
        const id=profileId(data?.id);
        if(!this.profiles().some(p=>p.id===id) || typeof data?.fullUserAgent!=='boolean')throw Error('Perfil ou precisão inválidos.');
        if(this.windows.has(id))throw Error('Feche o perfil para alterar a precisão.');
        this.store.setCompatibilityPrecision(id,data.fullUserAgent);
      }else if(action==='setMetadata'){
        const data=input as {id?:unknown;maskWebgl?:unknown}|null;
        const id=profileId(data?.id);
        if(!this.supportsMetadata || typeof data?.maskWebgl!=='boolean' || !this.profiles().some(p=>p.id===id))throw Error('Perfil ou política WebGL incompatível.');
        if(this.windows.has(id))throw Error('Feche o perfil para alterar a proteção WebGL.');
        this.store.setCompatibilityMask(id,data.maskWebgl);
      }else if(action==='inspect'){
        const id=profileId(input),win=this.windows.get(id),profile=this.profiles().find(row=>row.id===id);
        if(!win || !profile)throw Error('Abra o perfil para medir a janela.');
        const inspector=this.inspectors.get(id);
        if(!inspector)throw Error('Inspector indisponível nesta janela.');
        const gate=inspector.verifyBeforeNavigation(inspector.url,profile.fullUserAgent);
        try{
          await win.openLocalInspector(gate.url);
          if(!await gate.completed)throw Error('O Inspector não confirmou as políticas do perfil.');
        }finally{gate.cancel();}
      }else if(action==='open'||action==='close'){
        const id=profileId(input),profile=this.profiles().find(row=>row.id===id);
        if(!profile)throw Error('Perfil de compatibilidade desconhecido.');
        const active=this.windows.get(id);
        if(action==='close'){await active?.close();}
        else if(!active){
          if(!(await this.manager.status()).installed)throw Error('Reinstale a versão vinculada a este perfil.');
          const previous=legacyVersionFor(profile.key);
          const folder=previous
            ? await prepareLegacyCopy(this.userData,profile.key,this.release.id,id,dir=>ensureIdle(this.binary,dir))
            : await this.profileDirectory(id,profile.key);
          await ensureIdle(this.binary,folder);
          try{
            const last=(await readFile(join(folder,'Last Version'),'utf8')).trim();
            if(last!==this.release.version && last!==previous)throw Error('Versão do armazenamento incompatível. A abertura foi interrompida.');
          }catch(e){
            if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;
            if((await readdir(folder)).some(name=>name!=='.studio-migration.json'))throw Error('Versão do armazenamento ausente em perfil existente. A abertura foi interrompida.');
          }
          const sha=createHash('sha256');
          for await(const chunk of createReadStream(this.binary))sha.update(chunk);
          if(sha.digest('hex')!==this.release.files[this.release.executable])throw Error('O executável diverge do pacote verificado.');
          this.routeErrors.delete(id);
          const rtc=profile.rtc;
          const selected=rtc.mode==='inherit' && profile.restricted?'disable_non_proxied_udp':rtc.mode;
          const proxied=rtc.mode==='proxyOnly';
          const policy=nativeRtcPolicy(selected,proxied);
          const features=['WebRtcHideLocalIpsWithMdns'];
          if(selected==='blocked'){
            if(!this.supportsRtcBlock)throw Error('Este pacote não oferece bloqueio nativo de conexões WebRTC.');
            features.push('Privacy160BlockPeerConnections');
          }
          const reduceGraphics=profile.restricted && !profile.key.startsWith('chrome-testing-');
          if(reduceGraphics)features.push('Privacy160ReduceGraphicsInfo');
          if(profile.maskWebgl){
            if(!this.supportsMetadata)throw Error('A proteção WebGL salva exige um pacote compatível.');
            features.push('Privacy160MaskWebGLMetadata');
          }
          const privacyFlags=features.length?['--enable-features='+features.join(',')]:[];
          let bridge:ProfileBridge|undefined,inspector:Awaited<ReturnType<typeof serveNormalInspector>>|undefined;
          let native:NormalBrowser|undefined;
          const releaseUse=useEngine(this.binary);
          const release=()=>{
            releaseUse();
            bridge?.stop();inspector?.close();this.inspectors.delete(id);
            if(this.windows.delete(id))this.changed();
          };
          try{
            let rtcRoute:'direct'|'local-proxy'|'remote-proxy'='direct';
            if(rtc.mode==='proxyOnly'){
              const saved=this.store.readProxy(rtc.source);
              if(!saved)throw Error('WebRTC: a rota selecionada está indisponível. Confira o proxy antes de abrir.');
              const identity=this.store.identity(rtc.source).requested;
              bridge=await profileProxyBridge(saved.endpoint,saved.secret?await unseal(saved.secret):undefined,message=>this.routeErrors.set(id,message),identity.mode==='manual'?identity.dns:undefined,identity.mode==='manual'?identity.protectedPorts:undefined);
              rtcRoute=['127.0.0.1','::1','[::1]'].includes(saved.endpoint.host)?'local-proxy':'remote-proxy';
            }
            const engine='privacy160';
            inspector=await serveNormalInspector(id,()=>native?.networkOwners()??Promise.resolve([]),()=>undefined,this.release.version,resolveGraphicsPreset(),
              undefined,reduceGraphics?'Reduzido':'Real',undefined,{
                engine,executable:this.binary,fullUserAgent:profile.fullUserAgent,metadata:profile.maskWebgl?'Proteção estrita':'Nativa do pacote',
                rtcRoute,rtcRequested:selected,rtc:selected==='blocked'?'Desativado':policy
              });
            const route=bridge?['--proxy-server=socks5://127.0.0.1:'+bridge.port,'--proxy-bypass-list=<-loopback>;'+inspector.authority]:['--no-proxy-server'];
            const gate=selected==='blocked'?inspector.verifyBeforeNavigation(profile.home||'about:blank',profile.fullUserAgent):undefined;
            const startup=previous && !gate
              ? ['--restore-last-session',...(profile.home?[profile.home]:[])]
              : [gate?.url||profile.home||'about:blank'];
            const launchFolder=await nativeProfilePath(this.binary,folder);
            native=normalBrowser(this.binary,['--user-data-dir='+launchFolder,'--no-first-run','--no-default-browser-check','--disable-sync',...route,
              ...(profile.windowSize?['--window-size='+profile.windowSize.replace('x',',')]:[]),
              ...(profile.restricted?restrictions:[]),...(policy==='inherit'?[]:['--webrtc-ip-handling-policy='+policy]),...privacyFlags,
              ...(profile.fullUserAgent?['--disable-features=ReduceUserAgentMinorVersion']:[]),...startup],{...process.env},release);
            bridge?.attachNative(native.networkOwners);
            this.inspectors.set(id,inspector);this.windows.set(id,native);this.changed();
            await native.ready(true);
            if(gate && !await gate.completed)throw Error('WebRTC: o processo não confirmou o bloqueio na abertura.');
          }catch(error){try{await native?.close();}finally{release();}throw error;}
        }
      }else throw Error('Operação de motor inválida.');
    }finally{releaseMaintenance?.();this.currentOperation=undefined;this.pool.operation=undefined;this.pool.owner=undefined;finish();}
    return this.status();
  }
  resumeAfterCancelledQuit(){this.stopping=false;}
  async close(){
    this.stopping=true;this.cancel();
    try{
      await this.currentOperation;
      await Promise.all([...this.windows.values()].map(win=>win.close()));
    }catch(e){this.stopping=false;throw e;}
  }
}
