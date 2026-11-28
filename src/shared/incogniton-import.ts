import {validateIdentity,type IdentitySettings} from './identity';

export type IncognitonImportRow={
  name:string; group:string; home:string; tags:string; identity:IdentitySettings;
  sourceRow:number;
};
export type IncognitonImportPreview={
  rows:IncognitonImportRow[];
  warnings:string[];
  ignoredColumns:string[];
  sourceRows:number;
};

function csvRecords(data:string):string[][] {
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
    if(c===','||c===';'||c==='\n'||c==='\r'){
      if(c===','||c===';'){row.push(field);field='';endedQuote=false;continue;}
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
  const delimiter=detectDelimiter(data);
  // Safely normalize delimiter outside quoted fields only.
  let normalized='',quoted=false;
  for(let i=0;i<data.length;i++){
    const c=data[i];
    if(c==='"'){if(quoted&&data[i+1]==='"'){normalized+='""';i++;continue;}quoted=!quoted;normalized+=c;continue;}
    normalized+=!quoted&&c===delimiter?',':c;
    if(!quoted&&c!==delimiter&&c=== (delimiter===','?';':',')) {
      // The opposite delimiter is ordinary text (important in names/notes).
    }
  }
  return csvRecords(normalized);
}

const consumed=new Set(['profile_name','profile_group','group','profile_notes',
  'timezone_timezone_name','webrtc_behavior','simulated_operating_system']);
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
    const identity=validateIdentity({version:1,mode:'manual',languages:[],
      referenceTimeZone:zone||null,webRTC:rtc==='disabled'?'blocked':rtc==='altered'?'altered':'inherit'});
    const notes=key(values,'profile_notes');
    if(notes)warnings.push('Notas do Incogniton não são transferidas (linha '+(index+2)+').');
    rows.push({name,group,home:'',tags:'',identity,sourceRow:index+2});
  }
  if(ignoredColumns.length)warnings.push('Colunas não transferidas: '+ignoredColumns.join(', ')+'.');
  warnings.push('Cookies, senhas, extensões, histórico, proxies e fingerprints proprietárias não são transferidos pelo CSV.');
  return {rows,warnings,ignoredColumns,sourceRows:matrix.length};
}
