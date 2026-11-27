import {restrictionKeys,type ApiRestriction} from '../shared/api-restrictions';
import type {IdentitySettings} from '../shared/identity';
import type {Fields,Report} from '../shared/inspector';

export function restrictionReadings(identity:IdentitySettings, report:Report) {
  const {canvas,audio,webgl,webgpu}=report.categories;
  function offscreenFields(value:Fields[string] | undefined) {
    return value && typeof value==='object' && !Array.isArray(value) ? value : {};
  }
  const surfaces = [offscreenFields(canvas.values.offscreen),offscreenFields(report.categories.worker?.values.offscreen)];
  function capture(key:ApiRestriction): {observed:string; denied:boolean|null} {
    if (key==='canvasReadback' || key==='offlineAudio') {
      const r=key==='canvasReadback'?canvas:audio;
      if (r.status==='ok') return {observed:'Leitura concluída',denied:false};
      if (r.note===(key==='canvasReadback'?'SecurityError':'NotAllowedError'))
        return {observed:r.note,denied:true};
      return {observed:r.note??'Leitura incompleta',denied:null};
    }
    if (key==='webgl2' && Object.hasOwn(webgl.values,'webgl2'))
      return {observed:webgl.values.webgl2?'Contexto disponível':'Contexto indisponível',denied:!webgl.values.webgl2};
    if (key==='webgpu' && webgpu.values.api===true) {
      if (webgpu.status==='unavailable') return {observed:'Nenhum adaptador retornado',denied:true};
      if (typeof webgpu.values.maxTextureDimension2D==='number') return {observed:'Adaptador disponível',denied:false};
    }
    return {observed:'API indisponível ou coleta incompleta',denied:null};
  }
  return restrictionKeys.map(key=>{
    const requested=identity.mode==='manual' && !!identity.restrictions?.includes(key);
    let {observed,denied}=capture(key);
    const checks:(boolean|null)[]=[denied];
    let mixed=false;
    if (key==='canvasReadback' || key==='webgl2') {
      surfaces.forEach((surface,i)=>{
        const fields = key==='webgl2' ? ['webgl2'] : ['pixels','png'];
        for (const field of fields) {
          const value=surface[field];
          checks.push(field==='webgl2' ? (typeof value==='boolean' ? !value : null)
            : value==='SecurityError' ? true : value==='disponível' ? false : null);
          const label=field==='webgl2'?'WebGL 2':field==='png'?'PNG':'getImageData';
          const description=typeof value==='boolean' ? (value?'disponível':'indisponível') : value??'não medido';
          observed += ' · '+(i===0?'Offscreen na janela':'Worker dedicado')+' '+label+' '+description;
        }
      });
      mixed=checks.includes(false) && checks.includes(true);
      if (requested && checks.includes(false)) denied=false;
      else if (checks.includes(null) || checks.some(v=>v!==checks[0])) denied=null;
    }
    const result=!requested && mixed?'Disponibilidade varia entre contextos':denied===null?'Não medido':requested
      ? (denied?'Compatível com a restrição':'Divergência observada')
      : (denied?'Indisponível no controle atual':'Disponível');
    return {key,requested,observed,result};
  });
}
