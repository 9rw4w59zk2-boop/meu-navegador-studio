import {execFile,spawn,type ChildProcess} from 'node:child_process';
import {promisify} from 'node:util';
import {join} from 'node:path';
import {realpathSync} from 'node:fs';
import {previousFont} from './normal-preferences';
import {readdir} from 'node:fs/promises';
import type {IdentitySettings} from '../shared/identity';
import type {MediaPolicy} from '../shared/media';
import {httpsAddress} from '../shared/address';
import {normalPolicyNeeds} from '../shared/launch-readiness';

const run=promisify(execFile);
function windows(action:string,binary:string,args:string[]){
  return run(join(process.env.SystemRoot!,'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile','-NonInteractive','-ExecutionPolicy','RemoteSigned','-File',join(__dirname,'../scripts/privacy160-process.ps1'),
      '-Action',action,'-Executable',binary,...args],{windowsHide:true,timeout:18000});
}
// Chromium creates database files several levels below user-data-dir. Some
// Windows storage backends still fail on legacy MAX_PATH names.
export async function nativeProfilePath(binary:string,folder:string):Promise<string>{
  const databaseSuffix='Default/IndexedDB/https_example.local_0.indexeddb.leveldb/MANIFEST-000001';
  if(process.platform!=='win32' || join(folder,databaseSuffix).length<260)return folder;
  try {
    const {stdout}=await windows('profilePath',binary,['-ProfileDirectory',folder]);
    const candidate=stdout.trim();
    if(candidate && join(candidate,databaseSuffix).length<260 &&
        realpathSync.native(candidate).toLowerCase()===realpathSync.native(folder).toLowerCase())
      return candidate;
  } catch { /* Report the same actionable error when short names are unavailable. */ }
  throw Error('Abertura normal: caminho longo demais para os bancos do Chromium e sem nome curto utilizável no Windows.');
}

export async function ensureIdle(binary:string,folder:string){
  if(process.platform!=='win32'){
    try{
      await run('pkill',['-f',folder],{timeout:5000});
      await new Promise(resolve=>setTimeout(resolve,400));
    }catch{ /* none matching is success */ }
    return;
  }
  try{await windows('idle',binary,['-ProfileDirectory',folder]);}
  catch{throw Error('Abertura normal: não foi possível confirmar que o diretório está livre. Feche a janela anterior antes de tentar novamente.');}
}
export async function checkNormalPolicies(identity:IdentitySettings,media:MediaPolicy,folder:string,route:string){
  const needs=normalPolicyNeeds(identity,media,route);
  const files=await readdir(folder).catch((error:NodeJS.ErrnoException)=>{
    if(error.code==='ENOENT')return [];throw error;
  });
  if(files.some(file=>(file.startsWith('privacy160-original-') && file!=='privacy160-original-profile.cookie_controls_mode' && file!==previousFont && file!=='privacy160-original-intl.charset_default')))
    needs.push('restauração de preferências anteriores');
  if(needs.length)throw Error('Abertura normal: este perfil requer Laboratório para '+needs.join(', ')+'. As configurações continuam salvas.');
}

export function normalBrowser(binary:string,args:string[],env:NodeJS.ProcessEnv,finished:()=>void){
  // Windows reports the physical image path even when the package uses a directory junction.
  binary=realpathSync.native(binary);
  // Optional synthetic QA diagnostic. Keep only source file and line of a fatal
  // Chromium assertion; raw stderr can contain URLs, profile paths or tokens.
  const diagnostic=env.STUDIO_QA_NATIVE_DIAGNOSTICS==='1';
  const proc:ChildProcess=spawn(binary,diagnostic?['--enable-logging=stderr',...args]:args,{
    env,stdio:diagnostic?['ignore','ignore','pipe']:'ignore'
  });
  let fatalSite='';
  if(diagnostic){
    let tail='';
    proc.stderr?.setEncoding('utf8');
    proc.stderr?.on('data',(chunk:string)=>{
      const text=tail+chunk;
      const site=/FATAL:[^\r\n\]]*?([a-zA-Z0-9_]+\.(?:cc|cpp|h))[:(](\d{1,7})[)\]]/.exec(text);
      if(site && !fatalSite)fatalSite=site[1]+':'+site[2];
      tail=text.slice(-256);
    });
  }
  let ended=false;
  let resolveExit!:()=>void;
  const exited=new Promise<void>(resolve=>{resolveExit=resolve;});
  const end=()=>{if(!ended){ended=true;resolveExit();finished();}};
  proc.once('exit',end);proc.once('error',end);
  async function command(action:string){
    if(ended || !proc.pid)throw Error('O processo do perfil já encerrou.');
    return windows(action,binary,['-BrowserId',String(proc.pid)]);
  }
  let closing:Promise<void>|undefined;
  let pending:Promise<number[]>|undefined;
  function networkOwners():Promise<number[]>{
    if(ended || !proc.pid)return Promise.resolve([]);
    pending??=command('network').then(({stdout})=>ended?[]:[proc.pid!,...stdout.trim().split(/\s+/)
      .filter(s=>/^\d+$/.test(s)).map(Number)]).finally(()=>{pending=undefined;});
    return pending;
  }
  async function forward(urls:string[]){
    if(ended || !proc.pid)throw Error('O perfil encerrou.');
    const flags=args.filter(arg=>arg.startsWith('--') && arg!=='--restore-last-session');
    await run(binary,[...flags,...urls],{env,windowsHide:true,timeout:8000}).catch(()=>{
      throw Error('O Chromium não confirmou a abertura da página neste perfil.');
    });
  }
  return {
    async ready(retryWindow=false){
      try{
        try{await command('ready');}
        catch(error){
          const status=Number((error as NodeJS.ErrnoException).code);
          if(ended || !(status===8 || (retryWindow && status===5)))throw error;
          await command('ready');
        }
      }
      catch(error){
        const code=(error as NodeJS.ErrnoException).code;
        if(ended && typeof proc.exitCode==='number'){
          const status='0x'+(proc.exitCode>>>0).toString(16).padStart(8,'0');
          throw Error('Abertura normal: o Chromium encerrou antes de confirmar a janela ('+status+(fatalSite?', '+fatalSite:'')+').');
        }
        throw Error('Abertura normal: '+([5,8].includes(Number(code))?'o processo não apresentou uma janela no prazo.':
          ended?'o processo encerrou antes de abrir a janela (saída '+String(proc.exitCode??'indisponível')+').':'o Windows não confirmou a janela do executável (código '+String(code??'indisponível')+').'));
      }
    },
    async close(){
      if(ended)return;
      if(!closing){
        const request=command('close').then(()=>exited).catch((error:NodeJS.ErrnoException)=>{
          if(ended)return;
          const stage=Number(error.code)===6?' O Windows recebeu o pedido e ainda vê a janela.':
            Number(error.code)===7?' A janela fechou, mas o processo continua ativo.':'';
          throw Error('Fechamento normal: o processo ainda não confirmou a saída. Código do controle do Windows: '+String(error.code??'indisponível')+'.'+stage);
        });
        // A user can close the window while Windows is still checking its PID.
        closing=Promise.race([exited,request]).finally(()=>{closing=undefined;});
      }
      await closing;
    },
    async openSettings(url:`chrome://extensions/?id=${string}`|'chrome://extensions/'|'chrome://settings/content/all'|'https://chromewebstore.google.com/'|'chrome://settings/content/location'|`https://chromewebstore.google.com/detail/${string}`){
      await forward([url]);
    },
    async openLocalInspector(url:string){
      if(!/^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9]{48}(?:\/verify\/[a-f0-9]{32})?$/.test(url))throw Error('Endereço local do Inspector inválido.');
      await forward([url]);
    },
    async openVerifiedPages(urls:string[]){
      if(!urls.every(url=>httpsAddress(url)))throw Error('Abertura normal: página inicial inválida.');
      if(urls.length)await forward(urls);
    },
    networkOwners
  };
}
export type NormalBrowser=ReturnType<typeof normalBrowser>;
