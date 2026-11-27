import type { Report } from './inspector';

export interface Observation {
  readback?: Partial<Record<import('./identity').NoiseSurface,string>>;
  at: string; languages: string[]; zone: string | null; cpu: number | null; memory: number | null;
}

function validReadbackSample(key:string,value:unknown){
  if(typeof value!=='string' || value.length>2048)return false;
  const raw=value.startsWith('v2:')?value.slice(3):value;
  if(raw==='SecurityError' || raw==='NotAllowedError')return true;
  try{
    const values:unknown=JSON.parse(raw);
    if(!Array.isArray(values) || !values.length || values.length>(key==='audio'?64:128))return false;
    return values.every(n=>typeof n==='number' && Number.isFinite(n) &&
      (key==='audio' || (Number.isInteger(n) && n>=0 && n<=255)));
  }catch{return false;}
}

export function observationFrom(report: Report): Observation {
  const region = report.categories.region.values, hardware = report.categories.hardware.values;
  return { at: report.measuredAt, languages: Array.isArray(region.languages) ? region.languages.filter((v): v is string => typeof v === 'string') : [],
    zone: typeof region.timeZone === 'string' ? region.timeZone : null,
    cpu: typeof hardware.hardwareConcurrency === 'number' ? hardware.hardwareConcurrency : null,
    memory: typeof hardware.deviceMemory === 'number' ? hardware.deviceMemory : null };
}

export function validObservation(value: unknown): value is Observation {
  if (!value || typeof value !== 'object') return false;
  const v = value as Observation;
  const validReadback = v.readback === undefined || (v.readback !== null && typeof v.readback === 'object' &&
    !Array.isArray(v.readback) && Object.entries(v.readback).every(([k,s]) => ['canvas','audio','webglExport'].includes(k) &&
      validReadbackSample(k,s)));
  return validReadback && Object.keys(v).every(k=>['readback','at','languages','zone','cpu','memory'].includes(k)) && typeof v.at === 'string' && v.at.length === 24 && Number.isFinite(Date.parse(v.at)) &&
    Array.isArray(v.languages) && v.languages.length <= 64 && v.languages.every(s => typeof s === 'string' && s.length <= 100) &&
    (v.zone === null || typeof v.zone === 'string' && v.zone.length <= 100) &&
    [v.cpu,v.memory].every(n => n === null || typeof n === 'number' && Number.isFinite(n) && n > 0);
}
