import type {IdentitySettings} from '../shared/identity';

export type WebGpuAdapterReading={
  available:boolean;
  info:{vendor:string;architecture:string;device:string;description:string}|null;
};

/** Compare requested WebGPU policy to a page reading. Does not spoof adapter.info. */
export function verifyWebGpuPolicy(requested:IdentitySettings,reading:WebGpuAdapterReading):string[]{
  if(requested.mode!=='manual')return [];
  const blocked=!!requested.restrictions?.includes('webgpu');
  const reduced=!!requested.graphics;
  const problems:string[]=[];
  if(blocked){
    if(reading.available||reading.info)
      problems.push('WebGPU: adaptador disponível apesar do bloqueio solicitado');
    return problems;
  }
  if(!reading.available){
    problems.push('WebGPU: adaptador indisponível');
    return problems;
  }
  if(!reading.info){
    problems.push('WebGPU: adapter.info indisponível');
    return problems;
  }
  if(reduced){
    const disclosed=['vendor','architecture','device','description'] as const;
    const positive=disclosed.some(key=>{
      const value=reading.info![key];
      return typeof value==='string' && value.trim()!=='';
    });
    if(positive)
      problems.push('WebGPU: identificação do adaptador ainda exposta sob política Reduzido');
  }
  return problems;
}
