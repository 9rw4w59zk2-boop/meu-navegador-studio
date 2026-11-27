import {engineLabel} from '../shared/engine-label';
import {gpuCapabilityReferences} from '../shared/gpu-capabilities';

export function GpuCapabilityCatalog() {
  return <details className="workspace-guide">
    <summary>Referências de capacidades gráficas</summary>
    {gpuCapabilityReferences.map(ref => <article key={ref.id}>
      <h3>{ref.label}</h3>
      <p>Classe da GPU · {ref.adapterClass}</p>
      {ref.kind === 'measured' ? <>
        <p>Medição de {ref.measuredOn} · {engineLabel(ref.engine)} · Chromium {ref.chromium} · {ref.system} · {ref.configuration}</p>
        {ref.backend && <p>Backend WebGL · {ref.backend}</p>}
        {ref.maxTextureDimension2D === null ? <p>WebGPU · nenhum adaptador retornado no ensaio.</p>
          : <p>WebGPU · textura 2D máxima de {ref.maxTextureDimension2D} px. Resultado da computação: {ref.computeResult}.</p>}
        {ref.rgba8unorm && <p>Triângulo WebGPU · RGBA [{ref.rgba8unorm.join(', ')}]</p>}
        {ref.features && <details><summary>Recursos WebGPU medidos ({ref.features.length})</summary>
          <ul>{ref.features.map(feature => <li key={feature}>{feature}</li>)}</ul></details>}
        {ref.webglLimits.webgl !== null && <p>Textura máxima · WebGL 1: {ref.webglLimits.webgl} px · WebGL 2: {ref.webglLimits.webgl2} px.</p>}
      </> : <p>Alvo de {ref.maxTextureDimension2D} px para WebGL 1, WebGL 2 e WebGPU. Modelo sem medição local. O motor, o driver e os recursos disponíveis dependem da instalação.</p>}
      <small>{ref.source}</small>
    </article>)}
  </details>;
}
