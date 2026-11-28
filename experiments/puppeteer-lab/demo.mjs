import puppeteer from 'puppeteer-core';
import {mkdtemp, realpath, rm, writeFile} from 'node:fs/promises';
import {once} from 'node:events';
import {tmpdir} from 'node:os';
import {isAbsolute, join} from 'node:path';
import {pathToFileURL} from 'node:url';

const executablePath = process.env.STUDIO_QA_CHROME_EXE;
if (!executablePath || !isAbsolute(executablePath)) {
  throw Error('Defina STUDIO_QA_CHROME_EXE com o caminho absoluto do Chromium aprovado.');
}

const root = await mkdtemp(join(await realpath(tmpdir()), 'studio-puppeteer-demo-'));
let browser;
try {
  const file = join(root, 'demonstracao.html');
  const title = 'Meu Navegador Studio · Demonstração Puppeteer';
  await writeFile(file, `<!doctype html><html lang="pt-BR"><meta charset="utf-8">
<title>${title}</title><style>:root{color-scheme:dark}body{background:#161620;color:#f5f4fa;font:18px/1.6 system-ui;margin:12vh 10vw}h1{font-size:36px}p{max-width:50ch}</style>
<h1>Chromium de teste</h1><p>A janela está pronta. Digite um endereço na barra de navegação para começar.</p>
<p>Feche todas as janelas desta sessão para encerrar a demonstração e remover o perfil temporário.</p></html>`, {flag:'wx'});
  browser = await puppeteer.launch({executablePath, headless:false, userDataDir:join(root,'profile'),
    args:['--no-first-run','--no-default-browser-check']});
  const child = browser.process();
  const exited = once(child, 'exit');
  const version = await browser.version();
  if (!version.endsWith('/160.0.8176.0')) throw Error('Versão inesperada: '+version);
  const page = (await browser.pages())[0] ?? await browser.newPage();
  await page.goto(pathToFileURL(file).href, {waitUntil:'load'});
  await page.bringToFront();
  if (await page.title() !== title) throw Error('A página de demonstração não carregou.');
  console.log(JSON.stringify({status:'ready', pid:child.pid, version, title, at:new Date().toISOString()}));
  await exited;
} finally {
  try {
    if (browser?.connected) await browser.close();
  } finally {
    await rm(root, {recursive:true, force:true, maxRetries:12, retryDelay:250});
    console.log(JSON.stringify({status:'closed', temporaryDataRemoved:true, at:new Date().toISOString()}));
  }
}
