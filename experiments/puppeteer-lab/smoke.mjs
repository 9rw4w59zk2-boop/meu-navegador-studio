import puppeteer from 'puppeteer-core';
import {createServer} from 'node:http';
import {mkdtemp,rm,mkdir,writeFile,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

const executable=process.env.STUDIO_QA_CHROME_EXE;
if(!executable)throw Error('Defina STUDIO_QA_CHROME_EXE com o caminho absoluto do chrome.exe 160 aprovado.');
if(!/^(?:[A-Za-z]:[\\/]|\/)/.test(executable))throw Error('O executável precisa ter caminho absoluto.');
const work=await mkdtemp(join(tmpdir(),'studio-puppeteer-lab-'));
const profile=join(work,'profile');
let browser,server;
const requests=[];
const report={schema:'studio-puppeteer-lab-v1',status:'fail',executableVersion:null,executableSha256:null,
  tabs:[],reloads:0,controlEvents:[],runtimeMs:null,cleanup:'pending',limitations:[
    'Experimento funcional isolado; não integra Puppeteer ao Modo Avançado.',
    'Não valida Ao vivo, F5 da interface ou proxies do Studio.',
    'Puppeteer normalmente controla Chromium por CDP; não avalia ocultação de automação.'
  ]};
const started=Date.now();
try{
  const data=await readFile(executable);
  report.executableSha256=createHash('sha256').update(data).digest('hex');
  server=createServer((req,res)=>{
    requests.push({path:req.url,at:Date.now()});
    res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});
    res.end('<!doctype html><meta charset="utf-8"><title>Studio Puppeteer QA</title><h1>Local QA</h1><script>document.body.dataset.ready="yes";</script>');
  });
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
  const port=server.address().port;
  const base='http://127.0.0.1:'+port;
  browser=await puppeteer.launch({executablePath:executable,headless:false,userDataDir:profile,
    args:['--no-first-run','--no-default-browser-check'],timeout:45000});
  report.executableVersion=await browser.version();
  if(!report.executableVersion.includes('160.0.8176.0'))throw Error('Motor incorreto: '+report.executableVersion);
  let pages=await browser.pages();
  const first=pages[0]??await browser.newPage();
  await first.goto(base+'/primeira',{waitUntil:'load'});
  report.tabs.push({name:'primeira',title:await first.title(),ok:await first.$eval('body',x=>x.dataset.ready)==='yes'});
  const second=await browser.newPage();
  await second.goto(base+'/segunda',{waitUntil:'load'});
  report.tabs.push({name:'segunda',title:await second.title(),ok:await second.$eval('body',x=>x.dataset.ready)==='yes'});
  await first.bringToFront();
  report.controlEvents.push('alternar-para-primeira');
  await first.reload({waitUntil:'load'});
  report.reloads=requests.filter(x=>x.path==='/primeira').length-1;
  if(report.reloads!==1 || report.tabs.some(x=>!x.ok))throw Error('Falha no F5 ou abas.');
  await second.close();
  report.controlEvents.push('fechar-segunda');
  report.runtimeMs=Date.now()-started;
  report.status='pass';
}catch(error){
  report.error=error instanceof Error?error.message:String(error);
  process.exitCode=1;
}finally{
  try{if(browser)await browser.close();}catch{report.cleanup='browser-close-error';process.exitCode=1;}
  try{if(server)await new Promise(ok=>server.close(ok));}catch{report.cleanup='server-close-error';process.exitCode=1;}
  try{await rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:250});
    if(report.cleanup==='pending')report.cleanup='temporary-data-removed';
  }catch{report.cleanup='temp-cleanup-error';process.exitCode=1;}
  const output=process.env.STUDIO_QA_REPORT_PATH;
  if(output){
    try{await mkdir(resolve(output,'..'),{recursive:true});await writeFile(resolve(output),JSON.stringify(report,null,2)+'\n',{flag:'wx'});}
    catch(error){process.exitCode=1;report.reportError=String(error);}
  }
  console.log(JSON.stringify(report,null,2));
}
