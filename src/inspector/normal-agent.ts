import {mountNormalRtc} from './normal-rtc';
import {gpuReading} from './measure';
import {compareAgent,readAgent} from '../shared/browser-identity';

const button=document.querySelector<HTMLButtonElement>('#measure-agent')!;
const result=document.getElementById('agent-result')!;
button.addEventListener('click',async()=>{
  button.disabled=true;
  try {
    const {id,version,initial,profile}=JSON.parse(document.getElementById('agent-input')!.textContent!);
    const js=await readAgent();
    const response=await fetch(location.pathname+'/agent',{cache:'no-store',redirect:'error'});
    if(!response.ok || !version)throw Error();
    const comparison=compareAgent({profileId:id,engine:profile.engine,executable:profile.executable,version,source:'versão verificada na abertura'},js,initial,await response.json());
    const expected=profile.fullUserAgent?version:version.split('.')[0]+'.0.0.0';
    const tokens=[js.userAgent,comparison.documentHeaders?.['user-agent'],comparison.negotiatedHeaders?.['user-agent']].map(ua=>ua?.match(/\bChrome\/([\d.]+)\b/)?.[1]);
    const precision=tokens.some(token=>token && token!==expected)?'Divergente':tokens.every(token=>token===expected)?'Coerente':'Não medido';
    result.textContent=[precision==='Divergente'?'Divergente':comparison.result,profile.executable,'Precisão do perfil · '+precision+' · Chrome/'+expected,...comparison.rows.map(row=>row.field+' · '+row.result+' · '+JSON.stringify(row.observed)+' / '+JSON.stringify(row.reference))].join('\n');
  } catch {result.textContent='Parcial · não foi possível comparar as leituras com a requisição local.';}
  finally {button.disabled=false;}
});

const gpuButton=document.querySelector<HTMLButtonElement>('#measure-gpu')!;
gpuButton.addEventListener('click',async()=>{
  gpuButton.disabled=true;
  const output=document.getElementById('gpu-result')!;
  try {output.textContent=JSON.stringify(await gpuReading(),null,2);}
  catch {output.textContent='Falha ao consultar o adaptador desta janela.';}
  finally {gpuButton.disabled=false;}
});

mountNormalRtc();
