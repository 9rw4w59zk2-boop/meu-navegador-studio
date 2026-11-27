import type {StudioOutput} from '../../shared/studio';
export function comfyBase(port:unknown):string;
export function validateWorkflow(text:unknown):Record<string,unknown>;
export function getOutputs(entry:unknown):StudioOutput[];
export function validId(id:unknown):id is string;
export function localRequest(port:unknown,path:string,options?:RequestInit):Promise<Response>;
