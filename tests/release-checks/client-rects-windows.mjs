/**
 * Execute on Windows with the actual Privacy160 browser, after npm ci:
 *   set STUDIO_PRIVACY160_CHROME=C:\path\to\chrome.exe
 *   node tests/release-checks/client-rects-windows.mjs
 * Does not touch installed Studio profiles, data or settings.
 */
import assert from 'node:assert/strict';
import {mkdtemp, writeFile, rm, mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {chromium} from 'playwright-core';
import {build} from 'esbuild';
import {pathToFileURL} from 'node:url';

const binary=process.env.STUDIO_PRIVACY160_CHROME;
if (!binary) {console.error('Defina STUDIO_PRIVACY160_CHROME para o Chromium 160 testado.');process.exit(2);}
const tmp=await mkdtemp(join(tmpdir(),'studio-rects-qa-'));
const profile=join(tmp,'profile');
await mkdir(profile);
const other=join(tmp,'other');
await mkdir(other);
await writeFile(join(other,'manifest.json'),JSON.stringify({manifest_version:3,name:'QA auxiliar',version:'1.0.0',
  content_scripts:[{matches:['http://127.0.0.1/*'],js:['mark.js']}]}));
await writeFile(join(other,'mark.js'),"document.documentElement.dataset.qaAuxiliar='presente'");
const helper=join(tmp,'production-extension.mjs');
await build({entryPoints:['src/main/client-rects-extension.ts'],bundle:true,
  platform:'node',format:'esm',outfile:helper});
const {prepareClientRectsExtension}=await import(pathToFileURL(helper).href);
const html='<!doctype html><style>#hidden{display:none}#visible{width:170.046875px;height:30px;display:inline-block}</style>'+
  '<div id="hidden">hidden</div><div id="visible">texto internacional 日本語 العربية हिंदी</div>';
const server=createServer((request,response)=>{response.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});response.end(html)});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const port=server.address().port;
let context;
try {
  for(const enabled of [false,true,false]){
  const extension=await prepareClientRectsExtension(profile,enabled);
  context=await chromium.launchPersistentContext(profile,{executablePath:binary,headless:true,chromiumSandbox:true,
    ignoreDefaultArgs:['--disable-extensions'],args:['--load-extension='+[other,extension].filter(Boolean).join(',')]});
  const page=context.pages()[0]??await context.newPage();
  await page.goto('http://127.0.0.1:'+port+'/',{waitUntil:'load'});
  await page.waitForFunction(()=>document.documentElement.dataset.qaAuxiliar==='presente');
  const data=await page.evaluate(()=>{
    const hidden=document.querySelector('#hidden');
    const visible=document.querySelector('#visible');
    const h=hidden.getBoundingClientRect();
    const v=visible.getBoundingClientRect();
    const rects=visible.getClientRects();
    visible.style.visibility='hidden';
    const hiddenWidth=visible.getBoundingClientRect().width;
    visible.style.visibility='';

    const range=document.createRange();range.selectNodeContents(visible);
    const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);
    return {hidden:[h.x,h.y,h.width,h.height,hidden.getClientRects().length],
      hiddenWidth,rect: [v.x,v.y,v.width,v.height],item:rects.item(0)?.x,first:rects[0]?.x,
      nativeLayoutWidth:visible.offsetWidth,rangeCount:range.getClientRects().length,
      selection:selection.toString()};
  });
  assert.deepEqual(data.hidden,[0,0,0,0,0],'Geometria de conteúdo oculto alterada');
  assert.equal(data.first,data.item,'DOMRectList.item divergiu de [0]');
  assert.equal(data.hiddenWidth,170.046875,'Visibilidade alterou a geometria oculta');
  assert.equal(data.nativeLayoutWidth,170,'Layout real foi modificado');
  assert.equal(data.rect[2],enabled?170:170.046875,'Precisão reduzida não aplicada à largura fracionária');
  assert.ok(data.rangeCount>0 && data.selection.includes('日本語'),'Range ou seleção internacional falhou');
  console.log(JSON.stringify({status:'PASS',enabled,version:context.browser()?.version(),data},null,2));
  await context.close();context=undefined;
  }
} finally {
  await context?.close().catch(()=>{});
  await new Promise(resolve=>server.close(resolve));
  await rm(tmp,{recursive:true,force:true,maxRetries:5});
}
