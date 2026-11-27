import type { ExternalMeasurement } from '../shared/external-inspector';
import { hardwareLimits } from '../shared/identity';
import type { Fields, Report, Value } from '../shared/inspector';
import { expectedDates, headerMatches } from '../shared/regional';

export function ExternalRegion({meta,report}:{meta:ExternalMeasurement;report:Report}) {
  const manual = meta.requested.mode === 'manual' ? meta.requested : null;
  const langs = manual?.languages.length ? manual.languages : meta.ipRegion?.language ? [meta.ipRegion.language] : [];
  const primary=langs[0], zone=meta.ipRegion?.zone ?? manual?.referenceTimeZone;
  const sources: [string, Fields | undefined][] = [['Página',report.categories.region.values]];
  for (const [key,name] of [['iframe','Iframe local'],['worker','Dedicated Worker']] as const) {
    const data = report.categories[key].values.observed;
    sources.push([name, data && typeof data === 'object' && !Array.isArray(data) ? data : undefined]);
  }
  const render = (value:Value | undefined) => Array.isArray(value) ? JSON.stringify(value) : String(value ?? 'Indisponível');
  const rows: [string,string,Value | undefined,string][] = [
    ['navigator.language','language',primary,'Idioma primário'],
    ['navigator.languages','languages',langs.length ? langs : undefined,'Lista de conteúdo'],
    ['Intl.DateTimeFormat','dateLocale',primary,'Locale de datas'],
    ['Intl.NumberFormat','numberLocale',primary,'Locale de números'],
    ['Fuso IANA','timeZone',zone ?? undefined,'Intl.DateTimeFormat'],
    ['Date local e offset','dates',zone ? expectedDates(zone) : undefined,'Época UTC, ano, mês, dia, hora, minuto, offset']
  ];
  const hw = report.categories.hardware.values;
  sources[0] = ['Página',{...report.categories.region.values,...hw}];
  const limits = hardwareLimits(manual?.hardware);
  rows.push(['CPU lógica','hardwareConcurrency',limits.cpu ?? undefined,'navigator.hardwareConcurrency'],
    ['Memória reportada (GiB)','deviceMemory',limits.memory ?? undefined,'navigator.deviceMemory']);
  const header = meta.observedLanguage;
  return <table><thead><tr><th>Propriedade / mecanismo</th><th>Solicitado</th><th>Contexto e valor observado</th><th>Estado</th></tr></thead>
    <tbody><tr><th>Accept-Language</th><td>{langs.join(', ') || 'Automático'}</td><td>GET inicial do Inspector · {header ?? 'Sem leitura'}</td>
      <td>{!header ? 'Indisponível' : !langs.length ? 'Medido' : headerMatches(header,langs) ? 'Confirmado' : 'Erro'}</td></tr>
    {rows.map(([title,key,requested,method])=>{
      const measured = sources.filter(([,fields])=>fields?.[key] != null);
      const limit = key === 'hardwareConcurrency' || key === 'deviceMemory';
      const differs = measured.some(([,f])=>limit
        ? f![key] !== measured[0][1]![key] || typeof requested === 'number' && Number(f![key]) > requested
        : requested !== undefined && JSON.stringify(f![key]) !== JSON.stringify(requested));
      return <tr key={key}><th>{title}<small> · {method}</small></th><td>{requested === undefined ? 'Automático' : (limit ? 'Até ' : '') + render(requested)}</td>
        <td>{sources.map(([name,f])=><div key={name}>{name} · {render(f?.[key])}</div>)}</td>
        <td>{differs ? 'Erro' : !measured.length ? 'Indisponível' : measured.length < sources.length ? 'Parcial' : requested === undefined ? 'Medido' : 'Confirmado'}</td></tr>;
    })}
    <tr><th>WebRTC</th><td>{manual?.webRTC ?? 'Automático'}</td><td>Preferência nativa na abertura · {meta.observedRTC ?? 'Sem leitura'}</td>
      <td>{meta.peerConnectionBlocked?'Construção do peer bloqueada antes do site':meta.observedRTC ? 'Preferência confirmada antes do site' : 'Indisponível'}</td></tr>
    </tbody></table>;
}
