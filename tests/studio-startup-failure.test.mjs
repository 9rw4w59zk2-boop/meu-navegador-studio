import assert from 'node:assert/strict'
import test from 'node:test'
import {build} from 'esbuild'

const result = await build({
  stdin: {
    contents: `export {startupFailureDetail, keepChromiumAfterLaunchFailure} from './src/shared/startup-failure';
      export {BrowserUnavailableError} from './src/main/automation-lifecycle';`,
    resolveDir: process.cwd(), loader: 'ts'
  }, bundle: true, platform: 'node', format: 'esm', write: false, logLevel: 'silent'
})
const mod = await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'))

test('erros conhecidos de Tela/Versão passam intactos', () => {
  assert.equal(mod.startupFailureDetail(new Error('Tela: o Chromium não confirmou a tela e o conteúdo para teste de layout.')),
    'Tela: o Chromium não confirmou a tela e o conteúdo para teste de layout.')
  assert.equal(mod.startupFailureDetail(new Error('Versão: falta normal-layout-region.json em managed-engines/x.')),
    'Versão: falta normal-layout-region.json em managed-engines/x.')
})

test('Target closed e ENOENT deixam de virar a frase genérica opaca', () => {
  const closed = mod.startupFailureDetail(new Error('page.evaluate: Target page, context or browser has been closed'))
  assert.match(closed, /Janela fechada durante a inicialização/)
  const missing = mod.startupFailureDetail(new Error("ENOENT: no such file or directory, open 'C:\\\\x\\\\chrome.exe'"))
  assert.match(missing, /^Versão: arquivo do motor ausente/)
  const other = mod.startupFailureDetail(new Error('Protocol error (Target.createTarget): Something odd'))
  assert.match(other, /^Falha ao iniciar o Chromium 160: Protocol error/)
  assert.doesNotMatch(other, /Verifique o executável, a rota e o diretório do perfil/)
})

test('timeout de launchPersistentContext não vira "página demorou demais"', () => {
  const detail = mod.startupFailureDetail(new Error('browserType.launchPersistentContext: Timeout 20000ms exceeded.'))
  assert.match(detail, /^Inicialização:/)
  assert.doesNotMatch(detail, /Página demorou/)
})

test('BrowserUnavailableError preserva a mensagem de controle', () => {
  const err = new mod.BrowserUnavailableError('connection-lost')
  assert.equal(mod.startupFailureDetail(err), err.message)
})

test('após o Chromium abrir, falha de Tela/Fontes não manda fechar a janela', () => {
  assert.equal(mod.keepChromiumAfterLaunchFailure(new Error('Tela: o conteúdo não ficou no viewport'), {
    launched: true, closing: false, browserUnavailable: false
  }), true)
  assert.equal(mod.keepChromiumAfterLaunchFailure(new Error('Fontes: configuração de lançamento divergente.'), {
    launched: true, closing: false, browserUnavailable: false
  }), true)
  assert.equal(mod.keepChromiumAfterLaunchFailure(new Error('WebRTC: a política efetiva do perfil não pôde ser confirmada.'), {
    launched: true, closing: false, browserUnavailable: false
  }), true)
  assert.equal(mod.keepChromiumAfterLaunchFailure(new Error('Tela: x'), {
    launched: false, closing: false, browserUnavailable: false
  }), false)
  assert.equal(mod.keepChromiumAfterLaunchFailure(new Error('Tela: x'), {
    launched: true, closing: true, browserUnavailable: false
  }), false)
  assert.equal(mod.keepChromiumAfterLaunchFailure(new mod.BrowserUnavailableError('connection-lost'), {
    launched: true, closing: false, browserUnavailable: true
  }), false)
})

test('bloqueio obrigatório de mídia sem confirmação impede navegar',()=>{
  const failure=Object.assign(new Error('Mídia: não foi possível aplicar o bloqueio solicitado.'),{code:'STUDIO_PERMISSION_REQUIRED'})
  assert.equal(mod.keepChromiumAfterLaunchFailure(failure,{launched:true}),false)
  assert.equal(mod.startupFailureDetail(failure),failure.message)
})
