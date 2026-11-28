import type {WebGLLabels} from '../shared/identity';
import type {WebGLNativeProbe} from './advanced-webgl-probe';

export type AdvancedWebGLReportRow={
  profileId:string;
  name:string;
  fingerprint:string;
  requested:{webglLabels:WebGLLabels|null;[key:string]:unknown};
  observed:(WebGLNativeProbe&{[key:string]:unknown})|null;
  observationStatus:string;
};

export function assessAdvancedWebGLBatch(rows:AdvancedWebGLReportRow[]){
  const ids=new Set(rows.map(row=>row.profileId));
  const references=new Set(rows.map(row=>row.fingerprint));
  const profiles=rows.map(row=>{
    const issues:string[]=[];
    const expected=row.requested.webglLabels;
    if(!expected)issues.push('Sem metadados WebGL declarados na identidade salva');
    if(!row.observed)issues.push('Sem leitura real do navegador');
    for(const kind of ['webgl','webgl2'] as const){
      const actual=row.observed?.[kind];
      if(!actual){if(row.observed)issues.push(kind+': contexto indisponível');continue;}
      if(!actual.extension)issues.push(kind+': WEBGL_debug_renderer_info indisponível');
      if(!expected)continue;
      for(const key of ['vendor','renderer','unmaskedVendor','unmaskedRenderer'] as const){
        if(actual[key]!==expected[key])issues.push(kind+': '+key+' solicitado='+JSON.stringify(expected[key])+' observado='+JSON.stringify(actual[key]));
      }
    }
    if(!row.profileId || !row.fingerprint)issues.push('UUID ou referência ausente');
    const status=issues.length?'fail' as const:'pass' as const;
    return {...row,status,issues};
  });
  const issues:string[]=[];
  if(rows.length!==10)issues.push('Esperados 10 perfis, encontrados '+rows.length);
  if(ids.size!==rows.length)issues.push('UUID de perfil repetido');
  if(references.size!==rows.length)issues.push('Referência de fingerprint repetida');
  const verified=profiles.filter(row=>row.status==='pass').length;
  if(verified!==10)issues.push('Perfis com WebGL 1/2 confirmado: '+verified+'/10');
  return {
    status:issues.length?'fail' as const:'pass' as const,
    summary:{expectedProfiles:10,reportedProfiles:rows.length,uniqueProfileIds:ids.size,uniqueFingerprints:references.size,verifiedProfiles:verified,issues},
    profiles
  };
}
