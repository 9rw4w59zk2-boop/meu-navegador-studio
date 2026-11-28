import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {cp,mkdir,readFile,readdir,realpath,stat,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createServer} from 'node:http';
import WebSocket from 'ws';
import {setTimeout as wait} from 'node:timers/promises';
import {execFile,spawn} from 'node:child_process';
import {once} from 'node:events';
import {promisify} from 'node:util';
import {resolve} from 'node:path';
import {isolatedStudio} from './isolated-studio.mjs';

const active=JSON.parse(await readFile('resources/engine-packages/bundled.json','utf8'));
assert.equal(active.length,1);
const old='privacy159-159.0.8154.33-b4bc6c1db7ebbde4', key=old+'-private';
const legacyBinary=process.env.STUDIO_QA_LEGACY_ENGINE || join(process.env.LOCALAPPDATA,'Meu Navegador Studio','managed-engines',old,'chrome.exe');
const expected=JSON.parse(await readFile('resources/engine-packages/privacy159-releases.json','utf8')).find(row=>row.id===old);
const hash=createHash('sha256');for await(const chunk of createReadStream(legacyBinary))hash.update(chunk);
assert.equal(hash.digest('hex'),expected.files[expected.executable],'Executável histórico de ensaio não verificado.');

async function fileIndex(folder){
  const map={};
  async function walk(part){
    for(const entry of await readdir(join(folder,part),{withFileTypes:true})){
      const path=join(part,entry.name);
      if(entry.isDirectory())await walk(path);
      else{const h=createHash('sha256');for await(const b of createReadStream(join(folder,path)))h.update(b);map[path]=h.digest('hex');}
    }
  }
  await walk('');return map;
}
const receipts=[],requests=[];
let seeding=false;
const server=createServer((req,res)=>{
  const major=/Chrome\/(\d+)/.exec(req.headers['user-agent']||'')?.[1];
  if(req.url?.startsWith('/tab') || req.url==='/proof')requests.push([req.url,major]);
  res.setHeader('Cache-Control','no-store');
  if(req.url?.startsWith('/tab')){
    if(seeding&&major==='159')res.setHeader('Set-Cookie',['qa_disk=one; Path=/; Max-Age=86400; HttpOnly','qa_session=two; Path=/; HttpOnly']);
    res.setHeader('Content-Type','text/html');
    res.end(`<!doctype html><title>Migração local</title><script>
      ${seeding?"localStorage.qa='local';sessionStorage.qa='tab';":''}
      fetch('/proof',{method:'POST',body:JSON.stringify([localStorage.qa,sessionStorage.qa])});
    </script>`);
  }else if(req.url==='/proof'&&req.method==='POST'){
    let data='';req.on('data',b=>{if(data.length<300)data+=b;});req.on('end',()=>{
      const cookies=new Set((req.headers.cookie||'').split(/;\s*/));
      receipts.push({major,disk:cookies.has('qa_disk=one'),session:cookies.has('qa_session=two'),data:JSON.parse(data)});
      res.writeHead(204).end();
    });
  }else res.writeHead(404).end();
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
try{await isolatedStudio(process.argv[2],async({open,close,root})=>{
  let {catalog,page}=await open();await close();
  async function exercise(continueSession,quitBrowser=false){
    receipts.length=0;
    requests.length=0;
    const id=randomUUID(),source=join(catalog,'compatibility-profiles',key,id);
    await mkdir(source,{recursive:true});
    if(continueSession){
      const profile=join(source,'Default');
      await mkdir(profile);
      await writeFile(join(profile,'Preferences'),JSON.stringify({session:{restore_on_startup:1}}),{flag:'wx'});
    }
    const url='http://127.0.0.1:'+server.address().port+'/tab';
    const shortPath=async path=>{
      const {stdout}=await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','RemoteSigned','-File',
        resolve('scripts/privacy160-process.ps1'),'-Action','profilePath','-Executable',legacyBinary,'-ProfileDirectory',path],{windowsHide:true});
      const candidate=stdout.trim();
      assert.equal(await realpath(candidate),await realpath(path));
      return candidate;
    };
    const flags=['--user-data-dir='+await shortPath(source),'--no-first-run','--no-default-browser-check','--disable-background-networking',
      '--proxy-server=http://127.0.0.1:9','--proxy-bypass-list=127.0.0.1'];
    const nativeOptions={stdio:'ignore',env:{...process.env,LOCALAPPDATA:root}};
    const nativeCommand=(pid,action)=>promisify(execFile)('powershell.exe',[
      '-NoProfile','-NonInteractive','-ExecutionPolicy','RemoteSigned','-File',resolve('scripts/privacy160-process.ps1'),
      '-Action',action,'-Executable',legacyBinary,'-BrowserId',String(pid)
    ],{windowsHide:true,timeout:20000});
    if(continueSession){
      // Chromium applies --restore-last-session only to an already initialized profile.
      const warmup=spawn(legacyBinary,[...flags,'about:blank'],nativeOptions);
      const finished=once(warmup,'exit');
      try{await nativeCommand(warmup.pid,'ready');}
      finally{await nativeCommand(warmup.pid,'close');await finished;}
      assert.equal((await readFile(join(source,'Last Version'),'utf8')).trim(),expected.version);
      flags.push('--restore-last-session');
    }
    const netlog=join(root,'cookie-store-'+id+'.json');
    seeding=true;
    const quitControl=quitBrowser?['--remote-debugging-address=127.0.0.1','--remote-debugging-port=0']:[];
    const seed=spawn(legacyBinary,[...flags,...quitControl,'--enable-logging=stderr','--log-net-log='+netlog,url],{...nativeOptions,stdio:['ignore','ignore','pipe']});
    let fatalSite='',tail='';
    seed.stderr.setEncoding('utf8').on('data',chunk=>{
      const text=tail+chunk;
      const match=/FATAL:[^\r\n\]]*?([a-zA-Z0-9_]+\.(?:cc|cpp|h))[:(](\d{1,7})[)\]]/.exec(text);
      if(match&&!fatalSite) {
        fatalSite=match[1]+':'+match[2];
        const diagnosis=/DCHECK failed: status == Status::kUninstalling \(\d+ vs\. \d+\)/.exec(text);
        if(diagnosis)console.log('Assertiva nativa da origem sintética:',fatalSite,diagnosis[0]);
      }
      tail=text.slice(-256);
    });
    const exited=once(seed,'exit');
    try{
      const deadline=Date.now()+20000;
      while(!receipts.some(r=>r.major==='159')&&Date.now()<deadline)await wait(100);
      assert.ok(receipts.some(r=>r.major==='159'&&r.disk&&r.session),'Falha na origem do ensaio: '+JSON.stringify({requests,receipts}));
      // The native SQLite writer batches changes for up to 30 seconds.
      await wait(continueSession?35000:4000);
      if(continueSession){
        let liveDb;
        try{
          liveDb=new DatabaseSync(join(source,'Default','Network','Cookies'),{readOnly:true});
          const flags=liveDb.prepare("SELECT name, is_persistent FROM cookies WHERE name IN ('qa_disk','qa_session') ORDER BY name").all();
          console.log(JSON.stringify({while159Open:flags}));
        }catch{
          // Windows may lock the live database. The clean shutdown check below remains mandatory.
          console.log('Banco de cookies indisponível para leitura durante a sessão sintética.');
        }finally{liveDb?.close();}
      }
    }finally{
      if(quitBrowser && seed.exitCode===null && seed.signalCode===null){
        // Browser.close requests an orderly application exit; scope this QA-only transport to the synthetic source.
        let ws;
        try{
          const [port,path]=(await readFile(join(source,'DevToolsActivePort'),'utf8')).trim().split(/\r?\n/);
          assert.ok(/^[0-9]{1,5}$/.test(port)&&Number(port)>0&&Number(port)<=65535);
          assert.match(path,/^\/devtools\/browser\/[a-f0-9-]+$/);
          ws=new WebSocket('ws://127.0.0.1:'+port+path,{handshakeTimeout:5000});
          let transportError=false;
          ws.on('error',()=>{transportError=true;});
          await once(ws,'open');
          ws.send(JSON.stringify({id:1,method:'Browser.close'}));
          assert.equal(await Promise.race([exited.then(()=>true),wait(15000,false,{ref:false})]),true,transportError?'O controle perdeu a conexão antes da saída confirmada.':'O Chromium de origem não confirmou a saída.');
        }finally{ws?.close();if(seed.exitCode===null)await nativeCommand(seed.pid,'close');}
      }else if(seed.exitCode===null && seed.signalCode===null)await nativeCommand(seed.pid,'close');
      const [code,signal]=await exited;
      assert.equal(code,0,'Origem sintética Chromium 159 encerrou com '+(typeof code==='number'?'0x'+(code>>>0).toString(16):String(signal))+(fatalSite?' em '+fatalSite:'')+'. Verificação de migração interrompida antes de interpretar o NetLog.');
      seeding=false;
    }
    assert.equal((await readFile(join(source,'Last Version'),'utf8')).trim(),expected.version);
    // Default NetLog strips sensitive fields. Only store policy booleans and reason counts enter the report.
    const trace=JSON.parse(await readFile(netlog,'utf8'));
    const types=trace.constants.logEventTypes;
    const persistence=[],deletions={};
    for(const event of trace.events){
      if(event.type===types.COOKIE_STORE_SESSION_PERSISTENCE)persistence.push(event.params?.persistence);
      if(event.type===types.COOKIE_STORE_COOKIE_DELETED){
        const reason=String(event.params?.deletion_cause??event.params?.cause??'undisclosed');
        deletions[reason]=(deletions[reason]??0)+1;
      }
    }
    const prefs=JSON.parse(await readFile(join(source,'Default','Preferences'),'utf8'));
    console.log(JSON.stringify({continueSession,quitBrowser,persistence,deletions,closure:prefs.profile?.exit_type,sessionCleanupStatus:prefs.sessions?.session_data_status}));
    const cookieDb=new DatabaseSync(join(source,'Default','Network','Cookies'),{readOnly:true});
    let stored;
    try{
      const rows=cookieDb.prepare("SELECT name, is_httponly, has_expires, is_persistent FROM cookies WHERE name IN ('qa_disk','qa_session') ORDER BY name").all();
      for(const row of rows){
        assert.equal(row.is_httponly,1);
        assert.equal(row.has_expires,Number(row.name==='qa_disk'));
        assert.equal(row.is_persistent,row.has_expires);
      }
      stored=rows.map(row=>row.name);
    }finally{cookieDb.close();}
    assert.ok(stored.includes('qa_disk'));
    const sessionOnDisk=stored.includes('qa_session');
    const original=await fileIndex(source);
    const control=join(root,'controle-'+id);
    await cp(source,control,{recursive:true,force:false,errorOnExist:true});
    const controlArgs=flags.filter(flag=>!flag.startsWith('--user-data-dir=')&&flag!=='--restore-last-session');
    const reference=[];
    for(let pass=0;pass<2;pass++){
      const startControl=receipts.length;
      const controlProcess=spawn(legacyBinary,['--user-data-dir='+await shortPath(control),...controlArgs,'--restore-last-session'],nativeOptions);
      const controlExit=once(controlProcess,'exit');
      try{
        const deadline=Date.now()+25000;
        while(receipts.length===startControl&&Date.now()<deadline)await wait(100);
        const baseline=receipts.slice(startControl).find(row=>row.major==='159');
        assert.ok(baseline,'O 159 não reabriu a aba sintética no controle.');
        assert.ok(baseline.disk);
        assert.deepEqual(baseline.data,['local','tab']);
        if(pass===0)assert.equal(baseline.session,sessionOnDisk);
        reference.push(baseline);
        console.log(JSON.stringify({continueSession,quitBrowser,pass:pass+1,stored,nativeControl:baseline}));
      }finally{await nativeCommand(controlProcess.pid,'close');await controlExit;}
    }
    const db=new DatabaseSync(join(catalog,'perfis.sqlite'));
    try{
      db.prepare('INSERT INTO compatibility_profiles (id,name,home,release) VALUES(?,?,?,?)').run(id,'Migração sintética','',key);
      db.prepare('INSERT INTO compatibility_full_ua (id) VALUES(?)').run(id);
    }finally{db.close();}
    for(let pass=0;pass<2;pass++){
      ({page}=await open());
      const api=(action,input)=>page.evaluate(([a,i,k])=>window.desktop.compatibilityEngine(a,i,k),[action,input,active[0]]);
      const row=(await api('status')).profiles.find(p=>p.id===id);
      assert.ok(row?.restricted&&row?.fullUserAgent);
      const start=receipts.length;
      await api('open',id);
      try{
        const end=Date.now()+25000;
        while(receipts.length===start&&Date.now()<end)await wait(100);
        const got=receipts.slice(start).find(r=>r.major==='160');
        assert.ok(got,'A aba antiga não retornou no Chromium 160: '+JSON.stringify({requests,receipts}));
        // Compare equivalent transitions: migration first, then another last-window close.
        assert.deepEqual(got,{...reference[pass],major:'160'});
        console.log(JSON.stringify({continueSession,quitBrowser,pass:pass+1,stored,observed:got}));
      }catch(error){
        console.error('Primeira falha de migração:',error.message);
        const installed=join(catalog,'managed-engines',active[0],'chrome.exe');
        const copy=join(catalog,'compatibility-profiles',active[0]+'-private',id);
        const before=receipts.length;
        await promisify(execFile)(installed,['--user-data-dir='+copy,url+'?revisit'],{timeout:12000,windowsHide:true}).catch(()=>{});
        const until=Date.now()+8000;
        while(receipts.length===before&&Date.now()<until)await wait(100);
        console.log('Contraprova em aba nova (somente dados fictícios):',JSON.stringify(receipts.slice(before)));
        throw error;
      }finally{await api('close',id);}
      await close();
      assert.deepEqual(await fileIndex(source),original,'A origem foi modificada.');
      const copy=join(catalog,'compatibility-profiles',active[0]+'-private',id);
      assert.equal((await readFile(join(copy,'Last Version'),'utf8')).trim(),'160.0.8176.0');
      assert.ok((await stat(join(copy,'.studio-migration.json'))).isFile());
    }
    return sessionOnDisk;
  }
  const onlyQuit=process.argv[3]==='--saida-completa';
  if(!onlyQuit){
    await exercise(false);
    await exercise(true);
  }
  // Require a positive HttpOnly session-cookie transfer in addition to native expiration parity.
  assert.ok(await exercise(true,true),'A saída completa da origem não forneceu um cookie temporário para conferir a transferência.');
  console.log('Verificação dos cenários de migração selecionados concluída.');
});}finally{server.closeAllConnections();await new Promise(ok=>server.close(ok));}
