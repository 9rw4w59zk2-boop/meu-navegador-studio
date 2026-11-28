import {validateIdentity,type IdentitySettings} from './identity';

export function csvReferencePrivacy(identity:IdentitySettings):IdentitySettings {
  const base:Extract<IdentitySettings,{mode:'manual'}>=identity.mode==='manual'
    ?identity:{version:1,mode:'manual',languages:[],webRTC:'inherit',referenceTimeZone:null};
  // Values selected by the user in the Normal editor screenshots:
  // WebRTC Alterado; Canvas Noise; Audio Noise; WebGL Image Off;
  // WebGL Metadata Real (native); WebGPU Real (native).
  // Keep timezone, languages, display and hardware chosen separately.
  return validateIdentity({
    ...base,version:1,mode:'manual',webRTC:'altered',
    noise:['canvas','audio'],individualNoise:['canvas','audio'],
    fineNoise:undefined,canvasStep:undefined,audioBits:undefined,
    restrictions:(base.restrictions??[]).filter(x=>x!=='canvasReadback'&&x!=='offlineAudio'&&x!=='webgpu'),
    graphics:undefined,graphicsPreset:undefined,localWebgl:undefined,
    maskWebgl:undefined,webglLabels:undefined,nativeWebglInfo:true
  });
}

export type IncognitonImportRow={
  name:string; group:string; home:string; tags:string; identity:IdentitySettings;
  sourceRow:number;
  proxyUrl:string|null;
  proxyUsername:string|null;
  proxyPassword:string|null;
  fingerprintId:string|null;
};
export type IncognitonImportPreview={
  rows:IncognitonImportRow[];
  warnings:string[];
  ignoredColumns:string[];
  sourceRows:number;
};

function csvRecords(data:string,delimiter:','|';'):string[][] {
  const rows:string[][]=[];let row:string[]=[],field='',quoted=false,endedQuote=false;
  for(let i=0;i<data.length;i++){
    const c=data[i];
    if(quoted){
      if(c==='"' && data[i+1]==='"'){field+='"';i++;}
      else if(c==='"'){quoted=false;endedQuote=true;}
      else field+=c;
      continue;
    }
    if(c==='"' && !field && !endedQuote){quoted=true;continue;}
    if(c==='"' && (field||endedQuote))throw Error('CSV: aspas fora de um campo entre aspas.');
    if(c===delimiter||c==='\n'||c==='\r'){
      if(c===delimiter){row.push(field);field='';endedQuote=false;continue;}
      row.push(field);field='';endedQuote=false;
      if(row.some(v=>v.trim()))rows.push(row);
      row=[];
      if(c==='\r'&&data[i+1]==='\n')i++;
      continue;
    }
    if(endedQuote && c!==' ' && c!=='\t')throw Error('CSV: conteúdo após aspas de fechamento.');
    if(!endedQuote)field+=c;
  }
  if(quoted)throw Error('CSV: campo com aspas não fechado.');
  row.push(field);
  if(row.some(v=>v.trim()))rows.push(row);
  return rows;
}

function detectDelimiter(data:string):','|';' {
  // Count delimiters on the first unquoted header only.
  let commas=0,semicolons=0,quoted=false;
  for(let i=0;i<data.length;i++){
    const c=data[i];
    if(c==='"'){if(quoted&&data[i+1]==='"'){i++;continue;}quoted=!quoted;}
    else if(!quoted&&(c==='\n'||c==='\r'))break;
    else if(!quoted&&c===',')commas++;
    else if(!quoted&&c===';')semicolons++;
  }
  return semicolons>commas?';':',';
}
function parseCsv(data:string):string[][]{
  return csvRecords(data,detectDelimiter(data));
}

const consumed=new Set(['profile_name','profile_group','group','profile_notes',
  'timezone_timezone_name','webrtc_behavior','simulated_operating_system',
  'proxy_proxy_url','proxy_proxy_type','proxy_proxy_host','proxy_proxy_port',
  'proxy_proxy_username','proxy_proxy_password','proxy_username','proxy_password',
  'proxy_host','proxy_port','proxy_type','studio_fingerprint_id']);
export function parseIncognitonCsv(contents:string):IncognitonImportPreview {
  if(typeof contents!=='string'||contents.length>3_000_000)throw Error('O arquivo CSV excede o limite de 3 MB.');
  const data=contents.replace(/^\uFEFF/,'');
  if(data.includes('\0'))throw Error('O CSV contém bytes inválidos.');
  const matrix=parseCsv(data);
  if(matrix.length<2)throw Error('O CSV está vazio ou não contém perfis.');
  const headers=matrix.shift()!.map(x=>x.trim().toLowerCase());
  if(new Set(headers).size!==headers.length)throw Error('O CSV contém cabeçalhos repetidos.');
  if(!headers.includes('profile_name'))throw Error('CSV Incogniton: coluna profile_name não encontrada.');
  if(matrix.length>500)throw Error('Importe no máximo 500 perfis por arquivo.');
  const key=(values:string[],field:string)=>values[headers.indexOf(field)]?.trim()??'';
  const warnings:string[]=[];
  const ignoredColumns=headers.filter(c=>!consumed.has(c));
  const rows:IncognitonImportRow[]=[];
  for(const [index,values] of matrix.entries()){
    if(values.length!==headers.length)throw Error('CSV: quantidade de colunas inválida na linha '+(index+2)+'.');
    const name=key(values,'profile_name');
    if(!name||name.length>120)throw Error('Linha '+(index+2)+': informe nome de até 120 caracteres.');
    const platform=key(values,'simulated_operating_system').toLowerCase();
    if(platform&& !['windows','win','win32'].includes(platform))
      throw Error('Linha '+(index+2)+': somente perfis Windows são compatíveis com o Chromium 160 atual.');
    const group=key(values,'profile_group')||key(values,'group')||'Incogniton';
    if(group.length>120)throw Error('Linha '+(index+2)+': grupo muito longo.');
    const zone=key(values,'timezone_timezone_name');
    const rtc=key(values,'webrtc_behavior').toLowerCase();
    if(rtc && !['real','altered','disabled'].includes(rtc))
      throw Error('Linha '+(index+2)+': WebRTC_behavior desconhecido. Ajuste o CSV antes da importação.');
    // A native WebRTC policy without an explicit timezone must remain automatic.
    // The identity validator rejects a manual identity with no active setting.
    const identity=zone || rtc==='disabled' || rtc==='altered'
      ? validateIdentity({version:1,mode:'manual',languages:[],
          referenceTimeZone:zone||null,
          webRTC:rtc==='disabled'?'blocked':rtc==='altered'?'altered':'inherit'})
      : validateIdentity({version:1,mode:'automatic'});
    const proxyUrl=key(values,'proxy_proxy_url');
    const proxyHost=key(values,'proxy_proxy_host')||key(values,'proxy_host');
    const proxyPort=key(values,'proxy_proxy_port')||key(values,'proxy_port');
    const proxyType=key(values,'proxy_proxy_type')||key(values,'proxy_type')||'http';
    const proxyUsername=key(values,'proxy_proxy_username')||key(values,'proxy_username');
    const proxyPassword=key(values,'proxy_proxy_password')||key(values,'proxy_password');
    if((proxyUsername&&!proxyPassword)||(!proxyUsername&&proxyPassword))
      throw Error('Linha '+(index+2)+': usuário e senha do proxy devem estar completos.');
    if((proxyHost&&!proxyPort)||(!proxyHost&&proxyPort))
      throw Error('Linha '+(index+2)+': informe host e porta do proxy.');
    if(proxyUrl && proxyHost)throw Error('Linha '+(index+2)+': escolha URL ou host/porta do proxy, não ambos.');
    if(proxyType && !['http','https','socks5','socks5h'].includes(proxyType.toLowerCase()))
      throw Error('Linha '+(index+2)+': tipo de proxy desconhecido.');
    const endpoint=proxyUrl || (proxyHost?`${proxyType.toLowerCase()==='socks5h'?'socks5':proxyType.toLowerCase()}://${proxyHost}:${proxyPort}`:null);
    if((proxyUsername||proxyPassword)&&!endpoint)throw Error('Linha '+(index+2)+': credenciais sem endereço de proxy.');
    if(endpoint && (endpoint.length>4096 || /[\x00-\x1f\x7f]/.test(endpoint)))
      throw Error('Linha '+(index+2)+': endereço de proxy inválido.');
    const fp=key(values,'studio_fingerprint_id');
    if(fp && fp!=='auto' && !/^dolphin-\d{4,6}$/.test(fp))
      throw Error('Linha '+(index+2)+': studio_fingerprint_id deve ser auto ou um ID dolphin-0001 válido.');
    const notes=key(values,'profile_notes');
    if(notes)warnings.push('Notas do Incogniton não são transferidas (linha '+(index+2)+').');
    rows.push({name,group,home:'',tags:'',identity,sourceRow:index+2,
      proxyUrl:endpoint,proxyUsername:proxyUsername||null,proxyPassword:proxyPassword||null,
      fingerprintId:headers.includes('studio_fingerprint_id')?(fp||'auto'):null});
  }
  if(ignoredColumns.length)warnings.push('Colunas não transferidas: '+ignoredColumns.join(', ')+'.');
  warnings.push('Cookies, senhas de sites, extensões, histórico e sessões não são transferidos pelo CSV. Proxies informados no arquivo serão configurados; credenciais serão protegidas no Windows. IDs Studio usam o catálogo instalado, não convertem fingerprints proprietárias.');
  return {rows,warnings,ignoredColumns,sourceRows:matrix.length};
}
