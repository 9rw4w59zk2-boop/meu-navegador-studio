import type {ControlModeAudit} from './automation-control-audit';

export type AutomationObservation={
  webdriver:boolean|null;
  source:'page-javascript'|'unavailable';
};
export type AutomationDiagnostic={
  status:'measured'|'partial'|'unavailable';
  requestedControl:'playwright-cdp';
  control:ControlModeAudit|null;
  observed:AutomationObservation;
  signals:{name:string;state:'present'|'absent'|'unknown';basis:string}[];
  interpretation:string;
  limitations:string[];
};
/** Exposes factual, bounded automation evidence; never guesses third-party classifier internals. */
export function summarizeAutomationSignals(
  control:ControlModeAudit|undefined,
  observed:unknown
):AutomationDiagnostic {
  const row=observed && typeof observed==='object'?observed as Record<string,unknown>:null;
  const webdriver=typeof row?.webdriver==='boolean'?row.webdriver:null;
  const flag=(name:string,active:boolean|undefined)=>{
    return {name,state:active===undefined?'unknown' as const:active?'present' as const:'absent' as const,
      basis:active===undefined?'sem parâmetros de inicialização':'argumentos de inicialização capturados'};
  };
  const signals=[
    flag('remote-debugging-port=0',control?.remoteDebuggingAutoPort),
    flag('remote-debugging-pipe',control?.remoteDebuggingPipe),
    flag('enable-automation',control?.enableAutomation),
    flag('headless',control?.headless),
    {name:'navigator.webdriver',state:webdriver===null?'unknown' as const:webdriver?'present' as const:'absent' as const,
      basis:webdriver===null?'sem leitura JavaScript':'leitura JavaScript na página do perfil'}
  ];
  return {
    status:control && webdriver!==null?'measured':control||webdriver!==null?'partial':'unavailable',
    requestedControl:'playwright-cdp',control:control??null,
    observed:{webdriver,source:webdriver===null?'unavailable':'page-javascript'},
    signals,
    interpretation:webdriver===true
      ? 'A propriedade webdriver indica automação nesta página; não demonstra a causa dos rótulos Jungle ou Diver.'
      : webdriver===false
        ? 'A propriedade webdriver não indica automação nesta leitura; outros sinais continuam possíveis.'
        : 'Não houve leitura de webdriver no perfil; nenhuma conclusão sobre a propriedade.',
    limitations:[
      'Jungle e Diver são classificações externas: este relatório não atribui seus mecanismos internos.',
      'A leitura de uma página não cobre workers, frames, tempos de sessão nem sinais de rede.',
      'Sem ocultação, alteração de propriedades JavaScript ou intervenção nos resultados de sites.'
    ]
  };
}
