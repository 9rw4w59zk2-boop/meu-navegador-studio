import type { ExternalMeasurement } from '../shared/external-inspector';
import type { Fields } from '../shared/inspector';

export function DisplayComparison({meta,values:v}:{meta:ExternalMeasurement;values:Fields}) {
  const requested = meta.requested.mode === 'manual' ? meta.requested.display : undefined;
  const applied = meta.appliedDisplay;
  const pair = (w:unknown,h:unknown) => w == null || h == null ? 'Indisponível' : w+' × '+h;
  const hint = (v:unknown) => v == null ? 'Ausente' : String(v);
  const match = (w:unknown,h:unknown=true) => w === true && h === true ? 'Coincide' : 'Difere';
  const received=(key:string,expected:unknown,unit:string,tolerance:number)=>{
    const n=v[key];
    if(typeof n!=='number')return 'ausente';
    return n+' '+unit+' ('+(typeof expected==='number' && Math.abs(n-expected)<=tolerance?'coincide':'difere')+')';
  };
  return <section><h2>Janela, tela e escala</h2>
    <table><thead><tr>{['Grandeza','Configurado','Na abertura','Nesta medição'].map(s=><th key={s}>{s}</th>)}</tr></thead><tbody>
      <tr><th>Janela externa (DIP)</th><td>{requested?.size?.replace('x',' × ') ?? 'Automático'}</td><td>{pair(applied?.width,applied?.height)}</td><td>{pair(v.outerWidth,v.outerHeight)}</td></tr>
      <tr><th>Tela (px lógicos)</th><td>{requested?.layout?.screen ?? (requested?.screen==='workArea'?'Área útil':'Monitor inteiro')}</td><td>{pair(applied?.screenWidth,applied?.screenHeight)}</td><td>{pair(v.width,v.height)}</td></tr>
      <tr><th>Área disponível (px lógicos)</th><td>{requested?.layout?'Área disponível da tela emulada':'Área útil do Windows'}</td><td>{pair(applied?.availWidth,applied?.availHeight)}</td><td>{pair(v.availWidth,v.availHeight)}</td></tr>
      <tr><th>Escala e DPR (px físicos/px CSS)</th><td>{requested?.scale ? requested.scale*100+'%' : requested?.layout?'100%':'Automático'}</td><td>{applied?.scale ?? 'Indisponível'}</td><td>{String(v.devicePixelRatio)}</td></tr>
      <tr><th>Conteúdo (px CSS)</th><td colSpan={2}>{requested?.layout?.viewport??'Depende da janela e do zoom'}</td><td>{pair(v.innerWidth,v.innerHeight)}</td></tr>
      <tr><th>Viewport visual (px CSS)</th><td colSpan={2}>Dimensões e fator visual</td><td>{pair(v.visualWidth,v.visualHeight)} · {hint(v.visualScale)}×</td></tr>
    </tbody></table>
    <p>Consultas CSS · tela {match(v.cssDeviceWidth,v.cssDeviceHeight)} · conteúdo {match(v.cssWidthRounded,v.cssHeightRounded)} após arredondar para px inteiros · resolução {match(v.cssResolution)}.</p>
    <p>Fetch local após Accept-CH · Sec-CH-DPR {received('secDpr',v.devicePixelRatio,'dppx',0.001)} · DPR {received('legacyDpr',v.devicePixelRatio,'dppx',0.001)} · Sec-CH-Viewport-Width {received('secWidth',v.innerWidth,'px CSS',1)} · Viewport-Width {received('legacyWidth',v.innerWidth,'px CSS',1)} · Sec-CH-Viewport-Height {received('secHeight',v.innerHeight,'px CSS',1)}.</p>
  </section>;
}
