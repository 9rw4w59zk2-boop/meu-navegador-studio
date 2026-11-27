import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { WebContentsView, type Session } from 'electron';
import { acceptAgentHints, agentHeaders, compareAgent, readAgent, type AgentRead, type HeadersRead } from '../shared/browser-identity';

type Capture = {document: HeadersRead|null; echo: HeadersRead|null};
const captures = new Map<string,Capture>();
export const observationPages = new Map<number,ReadonlySet<string>>();
let listening: Promise<string> | undefined;
let localOrigin: string | undefined;
export function targetsObserver(url:string) {
  return !!localOrigin && url.startsWith(localOrigin+'/');
}
async function listen() {
  let authority = '';
  const server = createServer((req,res) => {
    const match = /^\/([a-f0-9-]{36})\/(document|echo)$/.exec(req.url??'');
    const capture = match && captures.get(match[1]);
    if (!capture || req.method!=='GET' || req.headers.host!==authority) { res.writeHead(404).end(); return; }
    const document = match[2]==='document';
    capture[document?'document':'echo'] = agentHeaders(req.headers);
    res.writeHead(200,{'Content-Type':'text/html','Accept-CH':acceptAgentHints,'Cache-Control':'no-store',
      'Content-Security-Policy':"default-src 'none'; connect-src 'self'; frame-ancestors 'none'",
      'Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'}).end('<!doctype html><title>Inspector</title>');
  });
  await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const address=server.address();
  if (!address || typeof address==='string') throw Error('Observador local indisponível.');
  authority='127.0.0.1:'+address.port;
  server.unref();
  localOrigin='http://'+authority;
  return localOrigin;
}
export function observerOrigin() {
  return listening ??= listen().catch(err=>{listening=undefined;throw err;});
}

export async function observeElectron(profileId:string, session:Session) {
  const runtime={profileId,engine:'electron' as const,executable:process.execPath,version:process.versions.chrome,
    source:'process.versions.chrome e process.execPath do processo principal Electron'};
  const token=randomUUID(), capture:Capture={document:null,echo:null};
  let js:AgentRead|null=null, view:WebContentsView|undefined, timer:NodeJS.Timeout|undefined;
  try {
    const origin=await observerOrigin(), base=origin+'/'+token+'/', url=base+'document';
    if (await session.resolveProxy(url)!=='DIRECT') return compareAgent(runtime,js,null,null);
    view=new WebContentsView({webPreferences:{session,sandbox:true,contextIsolation:true,nodeIntegration:false,devTools:false}});
    const page=view.webContents;
    page.setWindowOpenHandler(()=>({action:'deny'}));
    captures.set(token,capture);
    observationPages.set(page.id,new Set([url,base+'echo']));
    const id=page.id;
    page.once('destroyed',()=>observationPages.delete(id));
    timer=setTimeout(()=>{if(!page.isDestroyed()) page.close();},6000);
    await page.loadURL(url);
    js=await page.executeJavaScript('('+readAgent.toString()+')()');
    await page.executeJavaScript("fetch('./echo',{cache:'no-store',credentials:'omit'}).then(r=>r.ok)");
  } catch { /* Remaining observations stay absent when the probe fails. */ }
  finally {
    clearTimeout(timer); captures.delete(token);
    if (view && !view.webContents.isDestroyed()) view.webContents.close();
  }
  return compareAgent(runtime,js,capture.document,capture.echo);
}
