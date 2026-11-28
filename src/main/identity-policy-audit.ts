import type {IdentitySettings} from '../shared/identity';
import {diagnoseCatalogGraphicsConsistency} from '../shared/normal-catalog-graphics';

export type IdentityPolicyAudit={
 mode:'automatic'|'manual';
 webglMetadata:'native'|'mask'|'declared'|'compatible'|'native-info';
 webglImage:'noise'|'off';
 canvas2d:'noise'|'block'|'native';
 audioContext:'noise'|'block'|'native';
 webgpu:'real'|'reduced'|'blocked';
 webgl2:'enabled'|'blocked';
 webRTC:string;
 language:string[];
 timezone:string|null;
 hardware:'native'|{cpu:number|null;memory:number|null};
 declaredWebgl?:{vendor:string;renderer:string;unmaskedVendor:string;unmaskedRenderer:string};
 /** Present when declared WebGL coexists with a WebGPU policy that needs QA attention. */
 graphicsConsistency?:{contradictory:boolean;diagnosis:string;webgpuPolicy:'real'|'reduced'|'blocked'};
};
export function auditIdentityPolicy(identity:IdentitySettings):IdentityPolicyAudit{
 if(identity.mode!=='manual')return {mode:'automatic',webglMetadata:'native',webglImage:'off',canvas2d:'native',audioContext:'native',
 webgpu:'real',webgl2:'enabled',webRTC:'inherit',language:[],timezone:null,hardware:'native'};
 const restrictions=identity.restrictions??[],noise=identity.noise??[];
 const webglMetadata=identity.graphics==='compatible'?'compatible':
   identity.webglLabels?'declared':identity.nativeWebglInfo?'native-info':
   identity.maskWebgl?'mask':'native';
 const consistency=diagnoseCatalogGraphicsConsistency(identity);
 return {
 mode:'manual',webglMetadata,
 webglImage:noise.includes('webglExport')?'noise':'off',
 canvas2d:restrictions.includes('canvasReadback')?'block':noise.includes('canvas')?'noise':'native',
 audioContext:restrictions.includes('offlineAudio')?'block':noise.includes('audio')?'noise':'native',
 webgpu:restrictions.includes('webgpu')?'blocked':identity.graphics?'reduced':'real',
 webgl2:restrictions.includes('webgl2')?'blocked':'enabled',
 webRTC:identity.webRTC,language:[...identity.languages],timezone:identity.referenceTimeZone,
 hardware:identity.hardware==='restricted'?{cpu:2,memory:2}:identity.hardware??'native',
 ...(identity.webglLabels?{declaredWebgl:{...identity.webglLabels}}:{}),
 ...(consistency?{graphicsConsistency:{contradictory:consistency.contradictory,diagnosis:consistency.diagnosis,webgpuPolicy:consistency.webgpuPolicy}}:{})
 };
}
export function compareIdentityPolicies(normal:IdentityPolicyAudit,advanced:IdentityPolicyAudit){
 const fields=['mode','webglMetadata','webglImage','canvas2d','audioContext','webgpu','webgl2','webRTC','language','timezone','hardware'] as const;
 return fields.map(field=>({field,normal:normal[field],advanced:advanced[field],
   equal:JSON.stringify(normal[field])===JSON.stringify(advanced[field])})).filter(item=>!item.equal);
}
