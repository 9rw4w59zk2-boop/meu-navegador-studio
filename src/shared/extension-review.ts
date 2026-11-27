export const maxManifestBytes=1024*1024;
export interface ExtensionReview {
 name:string;version:string;manifestVersion:2|3;
 permissions:string[];optionalPermissions:string[];hosts:string[];optionalHosts:string[];contentMatches:string[];
 localizedName:boolean;hasBackground:boolean;hasContentScripts:boolean;
}
const object=(value:unknown):Record<string,unknown>=>{if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Manifesto inválido.');return value as Record<string,unknown>;};
function text(value:unknown,max:number):string{if(typeof value!=='string'||!value.trim()||value.length>max||/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(value))throw Error('Campo de manifesto inválido.');return value;}
function list(value:unknown):string[]{if(value===undefined)return [];if(!Array.isArray(value)||value.length>256)throw Error('Lista de permissões inválida ou extensa.');return [...new Set(value.map(v=>text(v,2048)))].sort();}
export function reviewManifest(raw:unknown):ExtensionReview{
 const m=object(raw);const manifestVersion=m.manifest_version;if(manifestVersion!==2&&manifestVersion!==3)throw Error('Versão de manifesto não reconhecida.');
 const name=text(m.name,256),version=text(m.version,32);
 if(!/^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){0,3}$/.test(version)||version.split('.').some(v=>Number(v)>65535)||version.split('.').every(v=>Number(v)===0))throw Error('Versão da extensão inválida.');
 const scripts=m.content_scripts===undefined?[]:m.content_scripts;if(!Array.isArray(scripts)||scripts.length>256)throw Error('Lista de scripts inválida ou extensa.');
 const matches=new Set<string>();for(const script of scripts){for(const v of list(object(script).matches)){matches.add(v);if(matches.size>256)throw Error('Lista de origens extensa.');}}
 const isHost=(s:string)=>s==='<all_urls>'||s.includes('://');
 const p=list(m.permissions),op=list(m.optional_permissions);
 return {name,version,manifestVersion,localizedName:/^__MSG_.+__$/.test(name),permissions:p.filter(s=>!isHost(s)),optionalPermissions:op.filter(s=>!isHost(s)),hosts:[...new Set([...list(m.host_permissions),...p.filter(isHost)])].sort(),optionalHosts:[...new Set([...list(m.optional_host_permissions),...op.filter(isHost)])].sort(),contentMatches:[...matches].sort(),hasBackground:m.background!==undefined,hasContentScripts:scripts.length>0};
}
