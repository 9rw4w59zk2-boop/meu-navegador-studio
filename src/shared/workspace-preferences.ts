import type {Engine, EngineState, ProfileView} from './profiles';
export const workspacePreferenceKey='meu-navegador.workspace-preferences.v1';
export const pageSizes=[15,25,50,100] as const;
export const orders=['name','group','created','updated'] as const;
export type ProfileOrder=typeof orders[number];
export type PageSize=typeof pageSizes[number];
export type EngineFilter=''|Engine;
export type StatusFilter=''|EngineState;
export interface WorkspacePreferences {version:1;favorites:string[];order:ProfileOrder;pageSize:PageSize;favoritesFirst:boolean;}
export const defaultWorkspacePreferences=():WorkspacePreferences=>({version:1,favorites:[],order:'name',pageSize:25,favoritesFirst:false});
const validId=(id:unknown):id is string=>typeof id==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
export function readWorkspacePreferences(value:unknown):WorkspacePreferences {
 const defaults=defaultWorkspacePreferences();
 if(!value||typeof value!=='object'||Array.isArray(value))return defaults;
 const v=value as Partial<WorkspacePreferences>;
 if(v.version!==1)return defaults;
 return {version:1,favorites:Array.isArray(v.favorites)?[...new Set(v.favorites.slice(0,10000).filter(validId))]:[],order:orders.includes(v.order as ProfileOrder)?v.order!:defaults.order,pageSize:pageSizes.includes(v.pageSize as PageSize)?v.pageSize!:defaults.pageSize,favoritesFirst:v.favoritesFirst===true};
}
export function toggleFavorite(prefs:WorkspacePreferences,id:string):WorkspacePreferences {
 if(!validId(id))return prefs;
 if(prefs.favorites.includes(id))return {...prefs,favorites:prefs.favorites.filter(f=>f!==id)};
 return {...prefs,favorites:[...prefs.favorites.slice(0,9999),id]};
}
const collator=new Intl.Collator('pt-BR',{sensitivity:'base',numeric:true});
const searchable=(text:string)=>text.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{M}/gu,'');
export interface ProfileFilters {group:string|null;search:string;status:StatusFilter;engine:EngineFilter;favoritesOnly:boolean;}
export function filterProfiles(profiles:readonly ProfileView[], filters:ProfileFilters,prefs:WorkspacePreferences):ProfileView[] {
 const favorites=new Set(prefs.favorites),query=searchable(filters.search.trim());
 const rows=profiles.filter(p=>(filters.group===null||p.group===filters.group)&&(!filters.status||p.state===filters.status)&&(!filters.engine||p.engine===filters.engine)&&(!filters.favoritesOnly||favorites.has(p.id))&&searchable([p.name,p.group,p.tags??'',p.id].join(' ')).includes(query));
 return rows.sort((a,b)=>(prefs.favoritesFirst?Number(favorites.has(b.id))-Number(favorites.has(a.id)):0)||(prefs.order==='updated'?b.updated-a.updated:prefs.order==='created'?b.created-a.created:prefs.order==='group'?collator.compare(a.group,b.group):0)||collator.compare(a.name,b.name)||a.id.localeCompare(b.id));
}
