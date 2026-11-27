export interface HostSample {
  sampledAt:number;
  cpu:{model:string|null;logicalCount:number;utilizationPercent:number|null;temperatureC:number|null};
  memory:{totalBytes:number;usedBytes:number};
  gpus:{name:string;utilizationPercent:number|null;vramUsedMiB:number|null;vramTotalMiB:number|null;temperatureC:number|null}[];
}
export interface StudioOutput {filename:string;subfolder:string;type:'output';}
export interface StudioJob {id:string;state:'queued'|'running'|'done'|'error';outputs:StudioOutput[];}
export interface ObsSample {version:string|null;live:boolean;reconnecting:boolean;cpu:number|null;fps:number|null;dropped:number|null;scene:string|null;scenes:string[];pluginAvailable:boolean;channels:{id?:string;name:string;live:boolean;bitrate:number|null}[];}
export interface GalleryItem {name:string;size:number;modified:number;}
export interface VpsSample {name:string;live:boolean;destinations:{platform:string;state:string}[];}
export type ComfyTarget=number|string;
export interface QaWindow {id:string;label:string;expires?:number;}
export interface StudioAPI {
  qaDisplays():Promise<{id:number;label:string;width:number;height:number}[]>;
  qaList():Promise<QaWindow[]>;
  qaOpen(count:number,display:number,seconds:number):Promise<QaWindow[]>;
  qaClose():Promise<QaWindow[]>;
  qaFocus(id:string):Promise<void>;
  qaCapture(id:string):Promise<string>;

  configureComfy(origin:string,token:string):Promise<string>;
  obsCommand(password:string,action:'start'|'stop'|'scene'|'startChannel'|'stopChannel',target?:string):Promise<boolean>;
  vpsStatus(origin:string,name:string,password:string):Promise<VpsSample>;
  generatePrompt(port:ComfyTarget,description:string,kind:string,model:string):Promise<string>;
  composePrompt(kind:string,description:string,style:string,details:string):Promise<string>;
  remoteDesktop(host:string):Promise<boolean>;

  updateStatus():Promise<StudioUpdate>;
  updateCheck():Promise<StudioUpdate>;
  updateDownload():Promise<StudioUpdate>;
  updateInstall():Promise<StudioUpdate>;
  obsStatus(password:string):Promise<ObsSample>;
  gallery():Promise<GalleryItem[]>;
  saveToGallery(port:ComfyTarget,id:string,index:number):Promise<string>;
  openGallery():Promise<void>;
  hardware():Promise<HostSample & {studioWorkingSetBytes:number}>;
  comfyStatus(port:ComfyTarget):Promise<{version:string|null}>;
  importWorkflow():Promise<{name:string;json:string}|null>;
  submitWorkflow(port:ComfyTarget,json:string):Promise<string>;
  jobStatus(port:ComfyTarget,id:string):Promise<StudioJob>;
  saveOutput(port:ComfyTarget,id:string,index:number):Promise<boolean>;
}

export interface StudioUpdate {current:string;next?:string;status:"idle"|"unavailable"|"checking"|"available"|"current"|"downloading"|"ready"|"installing"|"error";message?:string;percent?:number;bytes?:number;total?:number;speed?:number;}
