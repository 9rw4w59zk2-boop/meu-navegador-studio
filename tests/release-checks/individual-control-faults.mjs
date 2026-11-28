import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {once} from 'node:events';
import {execFileSync,spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createServer} from 'node:net';
import {build} from 'esbuild';
import {chromium} from 'playwright-core';

assert.equal(process.platform,'win32');
const binary=resolve(process.argv[2]);
const version=execFileSync('powershell.exe',['-NoProfile','-Command','(Get-Item -LiteralPath $env:QA_BINARY).VersionInfo.ProductVersion'],{env:{...process.env,QA_BINARY:binary},windowsHide:true,encoding:'utf8'}).trim();
assert.equal(version,'160.0.8176.0');
const source=await build({entryPoints:['src/main/individual-control.ts'],platform:'node',format:'cjs',bundle:true,write:false});
const mod={exports:{}};
new Function('module','exports','require',source.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url));
const start=mod.exports.startIndividualControl;
const folder=await mkdtemp(join(tmpdir(),'studio-control-fault-'));
const occupied=createServer(),children=[];
const launch=args=>{
 const child=spawn(binary,['--user-data-dir='+folder,'--no-first-run','--no-default-browser-check',...args,'about:blank'],{stdio:'ignore'});
 children.push(child);
 return child;
};
const connect=(ws,timeout)=>chromium.connectOverCDP(ws,{timeout});
try{
 let attempts=0;
 const first=await start(args=>{
   if(++attempts===1)occupied.listen(Number(args.find(a=>a.startsWith('--remote-debugging-port=')).split('=')[1]),'127.0.0.1');
   return launch(args);
 },connect);
 assert.equal(attempts,2);assert.ok(occupied.listening);
 const closed=once(first.child,'close'),disconnected=once(first.browser,'disconnected');
 first.child.kill();await Promise.all([closed,disconnected]);
 await assert.rejects(start(launch,async()=>{throw Error('handshake recusado pelo ensaio');}),/Falha/);
 const reopened=await start(launch,connect);
 const page=await reopened.browser.contexts()[0].newPage();
 assert.equal(await page.evaluate(()=>7*6),42);
 const exit=once(reopened.child,'close');
 const session=await reopened.browser.newBrowserCDPSession();
 await session.send('Browser.close').catch(()=>{});
 await exit;
 assert.ok(children.every(c=>c.exitCode!==null||c.signalCode!==null));
 console.log(JSON.stringify({version,collisionAttempts:attempts,foreignListenerPreserved:true,unexpectedExit:true,handshakeFailure:true,reopened:true,remainingMainProcesses:0}));
}finally{
 for(const child of children)if(child.exitCode===null && child.signalCode===null){const done=once(child,'close');child.kill();await done;}
 if(occupied.listening)await new Promise(r=>occupied.close(r));
 await rm(folder,{recursive:true,maxRetries:5,retryDelay:300});
}
