import type {WorkspaceMode} from '../shared/workspace';

export interface ProfileLaunchOptions { keepActive?:boolean }

/** Per-launch scheduler policy. Never changes visibility, focus, sandbox or Normal. */
export function backgroundArguments(workspace:WorkspaceMode,mode:'normal'|'laboratory',options:ProfileLaunchOptions={}):string[]{
  if(options.keepActive===undefined||options.keepActive===false)return [];
  if(options.keepActive!==true)throw Error('Opção de atividade em segundo plano inválida.');
  if(workspace!=='advanced'||mode!=='laboratory')throw Error('A atividade em segundo plano pertence às rotinas do modo Avançado.');
  return ['--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows'];
}
