/** The view is a preference; it never chooses a profile's storage implicitly. */
export type WorkspaceMode = 'normal' | 'advanced';
export function workspaceMode(value:unknown):WorkspaceMode {
  if(value!=='normal' && value!=='advanced')throw Error('Modo de trabalho inválido.');
  return value;
}
export interface WorkspaceRunning {
  normal:number|null;
  advanced:number|null;
  errors?:Partial<Record<WorkspaceMode,string>>;
}
export interface WorkspaceAPI {
  running():Promise<WorkspaceRunning>;
  current():Promise<WorkspaceMode>;
  select(mode:WorkspaceMode):Promise<WorkspaceMode>;
  onChange(callback:(mode:WorkspaceMode)=>void):()=>void;
}
export interface AdvancedAPI {
  call(name:string,args:unknown[]):Promise<any>;
  on(channel:string,listener:(...args:any[])=>void):()=>void;
}
