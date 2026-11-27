import type {VpsSample} from '../../shared/studio';
export function httpsOrigin(value:unknown):string;
export function serviceToken(value:unknown):string;
export function serviceRequest(origin:unknown,route:string,init?:RequestInit,token?:string):Promise<Response>;
export function normalizeVps(data:unknown,name:unknown):VpsSample;
export function readVps(origin:unknown,name:unknown,password:unknown):Promise<VpsSample>;
export function composePrompt(kind:unknown,description:unknown,style:unknown,details:unknown):string;
export function remoteHost(value:unknown):string;
export function generatePrompt(request:(path:string,init?:RequestInit)=>Promise<Response>,description:unknown,kind:unknown,model:unknown):Promise<string>;
