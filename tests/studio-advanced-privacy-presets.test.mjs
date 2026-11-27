import assert from 'node:assert/strict'
import test from 'node:test'
import {build} from 'esbuild'

const result = await build({
  stdin: {
    contents: `export * from './src/shared/advanced/privacidade';
      export { validateConfig, validateCreation } from './src/main/advanced/validation';
      export { configuracaoFavorito } from './src/shared/advanced/favoritos';`,
    resolveDir: process.cwd(), loader: 'ts'
  }, bundle: true, platform: 'node', format: 'esm', write: false, logLevel: 'silent'
})
const mod = await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'))
const uuid = 'bb20ab42-1f78-4d43-90dc-3aeb3dd6012c'
const otherUuid = 'bb20ab42-1f78-4d43-90dc-3aeb3dd6012d'

function config() { return {
  predefinicoesPrivacidade: [], predefinicaoPrivacidadePadrao:'anonimo',
  apagarAoSair:false, etiquetaApagarAoSair:'Testes',repoAtualizacao:'owner/repo'
} }
function options() { return {
  quantidade:3,nomeBase:'Testes',comecarDe:1,sistema:'windows',modoProxy:'nenhum',tipoProxy:'http',etiqueta:'QA'
} }

test('predefinição própria preserva cada opção e gera identidade Chromium válida',()=>{
  const ajustes={...mod.AJUSTES_DESLIGADOS,canvas:'noise',audio:'block',webglImage:'noise',webglMetadata:'mask',hardware:'on'}
  const identidade=mod.identidadeDaPredefinicao(ajustes,true)
  assert.equal(identidade.mode,'manual')
  assert.equal(identidade.webRTC,'proxyOnly')
  assert.deepEqual(identidade.noise,['canvas','webglExport'])
  assert.deepEqual(identidade.restrictions,['offlineAudio'])
  assert.equal(identidade.maskWebgl,true)
  assert.equal(identidade.hardware,'restricted')
  assert.equal(identidade.graphics,undefined)
  const semProtecao=mod.identidadeDaPredefinicao(mod.AJUSTES_DESLIGADOS,false)
  assert.equal(semProtecao.mode,'automatic')
  assert.equal(semProtecao.noise,undefined)
  assert.equal(semProtecao.graphics,undefined)
  const comProxy=mod.identidadeDaPredefinicao(mod.AJUSTES_DESLIGADOS,true)
  assert.equal(comProxy.mode,'manual')
  assert.equal(comProxy.webRTC,'proxyOnly')
})

test('salvar, escolher padrão, remover e validar nomes e opções próprios',()=>{
  const proprio={id:uuid,nome:'Minha combinação',ajustes:{...mod.AJUSTES_REFORCADOS,webglMetadata:'mask'}}
  const c=config()
  const p=mod.validateConfig({predefinicoesPrivacidade:[proprio],predefinicaoPrivacidadePadrao:uuid},c)
  assert.equal(p.predefinicaoPrivacidadePadrao,uuid)
  assert.deepEqual(p.predefinicoesPrivacidade?.[0].ajustes,proprio.ajustes)
  assert.throws(()=>mod.validateConfig({predefinicaoPrivacidadePadrao:uuid},c),/não existe/)
  assert.throws(()=>mod.validateConfig({predefinicoesPrivacidade:[proprio, {...proprio,id:otherUuid}]},c),/Já existe/)
  assert.throws(()=>mod.validateConfig({predefinicoesPrivacidade:[{...proprio,ajustes:{...proprio.ajustes,webglImage:'mask'}}]},c),/inválidas/)
  assert.throws(()=>mod.validateConfig({predefinicoesPrivacidade:[]},{...c,predefinicoesPrivacidade:[proprio],predefinicaoPrivacidadePadrao:uuid}),/não existe/)
})

test('cada novo lote e favorito guardam os ajustes escolhidos; ajustes incompletos são recusados',()=>{
  const custom={...mod.AJUSTES_REFORCADOS,canvas:'block',audio:'off',webglMetadata:'mask'}
  const lote={...options(),privacidade:'personalizada',ajustesPrivacidade:custom}
  const validado=mod.validateCreation(lote)
  assert.deepEqual(validado.ajustesPrivacidade,custom)
  assert.deepEqual(mod.configuracaoFavorito(lote).ajustesPrivacidade,custom)
  assert.throws(()=>mod.validateCreation({...lote,ajustesPrivacidade:undefined}),/Defina os controles/)
  assert.throws(()=>mod.validateCreation({...lote,privacidade:'anonimo'}),/exigem o modo personalizado/)
})
