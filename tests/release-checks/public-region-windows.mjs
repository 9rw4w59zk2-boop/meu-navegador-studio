// Opt-in public QA. Only the explicitly named synthetic laboratory entry is read.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {build} from 'esbuild';
import {setTimeout as sleep} from 'node:timers/promises';
import {isolatedStudio,forwardSyntheticPage} from './isolated-studio.mjs';

const lab=process.env.STUDIO_QA_PROXY_LAB;
const name=process.env.STUDIO_QA_PROXY_NAME;
assert.ok(lab && /^QA IPRoyal (GB|US|CL|DE)$/.test(name),'Selecione um cadastro sintético autorizado.');
const db=new DatabaseSync(join(lab,'perfis.sqlite'),{readOnly:true});
const proxy=db.prepare('select proxy_scheme scheme,proxy_host host,proxy_port port,proxy_secret secret from profiles where name=? and deleting=0').get(name);
db.close();
assert.ok(proxy?.secret && proxy.scheme==='http' && proxy.host==='geo.iproyal.com');
const encryptedKey=JSON.parse(await readFile(join(lab,'Local State'),'utf8')).os_crypt.encrypted_key;
const tag=ip=>createHash('sha256').update(ip).digest('hex').slice(0,10);
await isolatedStudio('--source',async({root,open})=>{
  const dest=join(root,'Meu Navegador Studio');
  await mkdir(dest,{recursive:true});
  // Keep only the DPAPI-wrapped key in the disposable userData. Electron performs decryption.
  await writeFile(join(dest,'Local State'),JSON.stringify({os_crypt:{encrypted_key:encryptedKey}}),{flag:'wx'});
  const {application,page,catalog}=await open();
  // All public HTTPS connections use the same lab proxy. No redirects or direct fallback.
  const helper=join(root,'audit.cjs');
  await build({stdin:{contents:`import {HttpsProxyAgent} from 'https-proxy-agent';import https from 'node:https';
    export function observe(endpoint,user,pass,url){
      const u=new URL('http://'+endpoint.host+':'+endpoint.port);u.username=user;u.password=pass;
      const agent=new HttpsProxyAgent(u,{timeout:12000});
      return new Promise((resolve,reject)=>{
        const req=https.get(url,{agent,signal:AbortSignal.timeout(15000)},res=>{
          if(res.statusCode!==200){res.resume();return reject(Error('HTTP '+res.statusCode));}
          let body='';res.setEncoding('utf8');res.on('data',s=>{body+=s;if(body.length>32768)res.destroy(Error('size'));});
          res.on('error',reject);res.on('end',()=>{try{resolve(JSON.parse(body))}catch{reject(Error('JSON'))}});
        });req.on('error',reject);
      }).finally(()=>agent.destroy());
    }`,resolveDir:process.cwd()},platform:'node',format:'cjs',bundle:true,outfile:helper});
  const services=['https://api.ipify.org/?format=json','https://ipwho.is/','https://ipinfo.io/json','https://ipapi.co/json/'];
  const rows=await application.evaluate(async({safeStorage},{helper,proxy,services})=>{
    const {observe}=process.getBuiltinModule('module').createRequire(helper)(helper);
    const {username,password}=JSON.parse((await safeStorage.decryptStringAsync(Buffer.from(proxy.secret))).result);
    return Promise.all(services.map(async url=>{
      try{
        const r=await observe(proxy,username,password,url);
        if(r.success===false||r.error||!r.ip)return {url,error:'sem registro geográfico'};
        return {url,ip:r.ip,country:r.country_code??r.country,city:r.city,zone:r.timezone?.id??r.timezone,
          lat:r.latitude??r.loc?.split(',').map(Number)[0],lon:r.longitude??r.loc?.split(',').map(Number)[1],accuracy:r.accuracy??null};
      }catch(e){return {url,error:/^HTTP \d+$/.test(e.message)?e.message:e.code??e.name};}
    }));
  },{helper,proxy,services});
  for(const r of rows)console.log(JSON.stringify({...r,ip:r.ip?tag(r.ip):undefined}));
  const observers=rows.filter(r=>r.zone && r.city && r.country?.length===2 && Number.isFinite(r.lat) && /ipwho\.is|ipapi\.co/.test(r.url));
  assert.ok(observers.length,'Nenhum observador compatível confirmou a rota pública.');
  const observer=observers[0];
  assert.ok(rows[0].ip===observer.ip,'A saída do serviço de IP diverge da saída do observador regional.');
  const html=join(root,'region.html');
  await writeFile(html,`<!doctype html><title>Medindo</title><script>(async()=>{
    const geo=await new Promise(r=>navigator.geolocation.getCurrentPosition(p=>r([p.coords.latitude,p.coords.longitude,p.coords.accuracy]),e=>r(e.code),{timeout:8000}));
    const ip=await fetch('https://api.ipify.org/?format=json',{cache:'no-store',signal:AbortSignal.timeout(15000)}).then(r=>r.json()).then(r=>r.ip).catch(()=>null);
    document.title='STUDIO-QA '+btoa(JSON.stringify({geo,ip,zone:Intl.DateTimeFormat().resolvedOptions().timeZone,permission:(await navigator.permissions.query({name:'geolocation'})).state}));
  })()</script>`);
  const [engine]=JSON.parse(await readFile('resources/engine-packages/bundled.json','utf8'));
  const bin=join(catalog,'managed-engines',engine,'chrome.exe');
  for(const advanced of [false,true]){
    const api=(method,...args)=>page.evaluate(([a,m,args])=>window.desktop[a?'advancedProfiles':'profiles'][m](...args),[advanced,method,args]);
    const id=await api('create',{name:'Auditoria regional',home:'',group:'QA',engine:'privacy160'});
    const space=advanced?join(catalog,'workspaces','advanced'):catalog;
    const synthetic=new DatabaseSync(join(space,'perfis.sqlite'));
    try{assert.equal(synthetic.prepare('update profiles set proxy_scheme=?,proxy_host=?,proxy_port=?,proxy_secret=? where id=?').run(proxy.scheme,proxy.host,proxy.port,proxy.secret,id).changes,1);}
    finally{synthetic.close();}
    await api('setIdentity',id,{version:1,mode:'manual',webRTC:'inherit',languages:[],referenceTimeZone:null,ipRegion:{endpoint:observer.url,location:true,zone:true,requireProxy:true}});
    const folder=join(space,'chromium160-profiles',id);await mkdir(join(folder,'Default'),{recursive:true});
    await writeFile(join(folder,'Default','Preferences'),JSON.stringify({profile:{default_content_setting_values:{geolocation:1,geolocation_with_options:{approximate:1,precise:1}}}}),{flag:'wx'});
    try{
      await api(advanced?'openLaboratory':'openNormal',id);
      await forwardSyntheticPage(bin,folder,pathToFileURL(html).href);
      const cmd=`$p=Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object {$_.ExecutablePath -eq $env:QA_BIN -and $_.CommandLine -match $env:QA_ID -and $_.CommandLine -notmatch '--type='}; foreach($b in $p){$title=(Get-Process -Id $b.ProcessId).MainWindowTitle;if($title -match 'STUDIO-QA ([a-zA-Z0-9+/=]+)'){[pscustomobject]@{data=$Matches[1];cdp=($b.CommandLine -match '--remote-debugging-(pipe|port)')}|ConvertTo-Json -Compress}}`;
      let result;
      const until=Date.now()+35000;
      while(Date.now()<until&&!result){
        const {stdout}=await promisify(execFile)('powershell.exe',['-NoProfile','-Command',cmd],{env:{...process.env,QA_BIN:bin,QA_ID:id},windowsHide:true});
        if(stdout.trim())result=JSON.parse(stdout);else await sleep(350);
      }
      assert.ok(result,'A janela não devolveu a medição');
      const reading=JSON.parse(Buffer.from(result.data,'base64').toString());
      console.log(advanced?'Avançado':'Normal',JSON.stringify({...reading,ip:reading.ip?tag(reading.ip):null,cdp:result.cdp}));
      assert.equal(result.cdp,advanced);assert.equal(reading.permission,'granted');assert.deepEqual(reading.geo,observer.accuracy==null?2:[observer.lat,observer.lon,observer.accuracy]);
      assert.ok(reading.ip===observer.ip,'A saída mudou entre conexões');
      assert.equal(reading.zone,new Intl.DateTimeFormat('en',{timeZone:observer.zone}).resolvedOptions().timeZone);
    }finally{await api('close',id);}
  }
});
