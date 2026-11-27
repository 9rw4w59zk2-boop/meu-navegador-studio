/** Presentation-only model. It does not launch Chromium or prove persistence on Windows. */
export function installNormalMock(version) {
  if(typeof version !== 'string' || !version)throw new Error('A fixture exige a versão do package.json.');
  const clone=value=>structuredClone(value);
  const now=Date.UTC(2026,10,27,12);
  const profiles=[
    {id:'normal-one',name:'Trabalho',group:'Trabalho',tags:'Pesquisa',home:'https://example.com/',engine:'privacy160',created:now,updated:now,open:false,state:'closed',proxy:null,observation:null},
    {id:'normal-two',name:'Pessoal',group:'Pessoal',tags:'',home:'',engine:'privacy160',created:now,updated:now,open:true,state:'open',launchMode:'normal',proxy:null,observation:null},
    {id:'normal-three',name:'Referências',group:'Pesquisa',tags:'Leitura',home:'',engine:'electron',created:now,updated:now,open:false,state:'closed',proxy:null,observation:null}
  ];
  const calls=[],listeners=new Set(),modeListeners=new Set();
  const changed=()=>listeners.forEach(listener=>listener());
  const record=(name,args)=>calls.push({name,args:clone(args)});
  let mode='normal';
  const api={
    async list(){return clone(profiles);},
    onChange(listener){listeners.add(listener);return()=>listeners.delete(listener);},
    onProxyPaste(){return()=>{};},async discardProxyPaste(){},
    async create(settings,options){record('create',[settings,options]);const id=`normal-created-${profiles.length}`;profiles.push({...clone(settings),id,created:now,updated:now,open:false,state:'closed',proxy:null,observation:null});changed();return id;},
    async edit(id,settings){record('edit',[id,settings]);Object.assign(profiles.find(p=>p.id===id),clone(settings));changed();},
    async openNormal(id){record('openNormal',[id]);Object.assign(profiles.find(p=>p.id===id),{open:true,state:'open',launchMode:'normal'});changed();},
    async close(id){record('close',[id]);Object.assign(profiles.find(p=>p.id===id),{open:false,state:'closed'});changed();},
    async remove(id){record('remove',[id]);const i=profiles.findIndex(p=>p.id===id);if(i>=0)profiles.splice(i,1);changed();return true;},
    async duplicate(id){record('duplicate',[id]);const copy=clone(profiles.find(p=>p.id===id));copy.id=`normal-copy-${profiles.length}`;copy.name+=' (cópia)';copy.open=false;copy.state='closed';profiles.push(copy);changed();return copy.id;},
    async proxyLibrary(){return[];},async extensionLibrary(){return[];},async getIdentity(){return{version:1,mode:'automatic'};},
    async getMedia(){return{camera:'ask',microphone:'ask'};},async rotationOrigin(){return null;},async standby(){return null;},
    async rotationAuthorization(){return false;},async extensions(){return[];},async editableCookies(){return[];}
  };
  window.desktop={
    profiles:api,
    privacyPresetSources:{
      async list(){return profiles.filter(p=>p.engine==='privacy160').map(({id,name})=>({id,name}));},
      getIdentity:api.getIdentity,
      async getMedia(){return {camera:'ask',microphone:'ask'};}
    },
    advancedProfiles:{async list(){return[{id:'advanced-running',name:'Pesquisa 01',open:true}];},onChange(){return()=>{};}},
    workspace:{async current(){return mode;},async select(next){record('workspace.select',[next]);mode=next;modeListeners.forEach(listener=>listener(next));},onChange(listener){modeListeners.add(listener);return()=>modeListeners.delete(listener);},async running(){return{normal:profiles.filter(p=>p.open).length,advanced:1};}},
    async runtime(){return{app:version,electron:'45.4.1',chromium:'156.0.8078.100',privacy160:'160.0.8176.0',node:'24.0.0',generatorLimits:{cpu:[1,2,4,8,16],memory:[1,2,4,8,16,32]}};},
    async engineInventory(){return{checkedAt:new Date(now).toISOString(),motors:[{engine:'electron',installed:'156.0.8078.100',profileCount:1,attention:0},{engine:'privacy160',installed:'160.0.8176.0',profileCount:2,attention:0}],profiles:[],components:[]};},
    async compatibilityEngine(){return{name:'Chromium 159',version:'159.0.8154.33',supportsMetadata:true,supportsRtcBlock:false,routes:[],downloadable:false,downloadOrigin:null,sha256:'0'.repeat(64),packageBytes:0,partialBytes:0,installed:true,busy:false,profiles:[]};},
    async managedPackage(){return{name:'Pacote de prévia',installed:true};},
    onEngineDownloadProgress(){return()=>{};},async cancelEngineDownload(){},async reviewExtension(){return null;},async verifyBackup(){return null;},async recovery(){},
    studio:{async updateStatus(){return{current:version,status:'current'};},async checkUpdate(){return{current:version,status:'current'};}},
    async openHttps(){return{ok:true};}
  };
  window.__normalFixture={profiles,calls,changed};
}
