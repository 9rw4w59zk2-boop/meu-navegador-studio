import type { IdentitySnapshot } from '../shared/identity';
import type { Report } from '../shared/inspector';

export function IdentityComparison({ snapshot, report }: { snapshot: IdentitySnapshot; report: Report }) {
  const { requested, requestedHeader, observedHeader, observedNavigation, proxied, rtcPolicy } = snapshot;
  const rtc = requested.mode === 'manual' ? requested.webRTC : 'inherit';
  const expectedRTC = rtc === 'inherit' ? (proxied ? 'disable_non_proxied_udp' : 'default') : rtc;
  const zone = requested.mode === 'manual' ? requested.referenceTimeZone : null;
  const measuredZone = report.categories.region.values.timeZone;
  return <section className="comparison" aria-labelledby="comparison-title">
    <h2 id="comparison-title">Identidade do perfil</h2>
    <p>Modo {requested.mode === 'manual' ? 'manual' : 'automático'}. O cabeçalho vem da última navegação HTTPS observada no perfil. Use “Medir novamente” para atualizar a leitura.</p>
    <table><thead><tr><th>Preferência</th><th>Solicitado</th><th>Observado</th><th>Comparação</th></tr></thead>
    <tbody><tr><th scope="row">Accept-Language HTTPS</th><td>{requestedHeader ?? 'Padrão do Chromium'}</td>
      <td>{observedNavigation ? observedHeader ?? 'Campo ausente no evento de envio' : 'Aguardando navegação HTTPS'}</td>
      <td>{!observedNavigation ? 'Pendente' : !requestedHeader ? 'Automático' :
        observedHeader === requestedHeader ? 'Confirmado no envio' : 'Divergente'}</td></tr>
    <tr><th scope="row">Política WebRTC</th><td>{rtc === 'inherit' ? 'Herdar da rota · ' + expectedRTC : rtc}</td>
      <td>{rtcPolicy}</td><td>{rtcPolicy === expectedRTC ? 'Confirmada na janela' : 'Divergente'}</td></tr>
    <tr><th scope="row">Fuso horário</th><td>{zone ?? 'Sem referência'}</td>
      <td>{typeof measuredZone === 'string' ? measuredZone : 'Indisponível'}</td>
      <td>{zone ? 'Somente referência · ' + (typeof measuredZone !== 'string' ? 'sem leitura' : zone === measuredZone ? 'coincide' : 'diverge') : 'Medição local'}</td></tr>
    </tbody></table>
  </section>;
}
