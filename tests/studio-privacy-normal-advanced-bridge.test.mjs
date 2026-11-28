import assert from 'node:assert/strict'
import test from 'node:test'
import {build} from 'esbuild'
async function bundle(entry) {
  const compiled=await build({entryPoints:[entry],bundle:true,platform:'node',format:'esm',write:false,logLevel:'silent'})
  return import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'))
}
const privacy=await bundle('src/shared/advanced/privacidade.ts')
const desligado={...privacy.AJUSTES_DESLIGADOS}
const normal={version:1,mode:'manual',languages:['pt-BR'],referenceTimeZone:'America/Sao_Paulo',webRTC:'blocked',
  hardware:{cpu:4,memory:8},noise:['canvas','audio'],individualNoise:['canvas','audio'],
  geolocation:'block',dnt:true,blockThirdPartyCookies:true,blockLocalNetwork:true,restrictRangeRects:true}
test('preserva a predefinição antiga',()=>{
  assert.deepEqual(privacy.validarAjustesPrivacidade(desligado),desligado)
})
test('copia todos os valores da identidade Normal para o Avançado',()=>{
  const ajustado=privacy.validarAjustesPrivacidade({...desligado,identidadeNormal:normal})
  assert.deepEqual(privacy.identidadeDaPredefinicao(ajustado,false),normal)
})
test('configuração WebRTC de proxy exige rota correspondente',()=>{
  const comProxy={...normal,webRTC:'proxyOnly'}
  const ajustado=privacy.validarAjustesPrivacidade({...desligado,identidadeNormal:comProxy})
  assert.throws(()=>privacy.identidadeDaPredefinicao(ajustado,false),/proxy/i)
  assert.equal(privacy.identidadeDaPredefinicao(ajustado,true).webRTC,'proxyOnly')
})
test('preserva Client Rects Noise nos dois modos',()=>{
  const direct=privacy.identidadeDaPredefinicao({...desligado,clientRects:'noise'},false)
  assert.equal(direct.clientRectsNoise,true)
  const copied=privacy.validarAjustesPrivacidade({...desligado,identidadeNormal:{...normal,clientRectsNoise:true}})
  assert.equal(privacy.identidadeDaPredefinicao(copied,false).clientRectsNoise,true)
})

test('controles adicionais usam as mesmas regras de identidade e mídia do Normal',()=>{
  const extras={...desligado,cpu:4,memoria:4,janela:'1024x680',idiomas:['fr-FR'],fuso:'Europe/Paris',cameras:2,audioEntradas:0,audioSaidas:1}
  const identity=privacy.identidadeDaPredefinicao(extras,false)
  assert.deepEqual(identity.hardware,{cpu:4,memory:4})
  assert.equal(identity.display.size,'1024x680')
  assert.deepEqual(identity.virtualAudio,{inputs:0,outputs:1})
  assert.equal(identity.referenceTimeZone,'Europe/Paris')
  for(const change of [{cpu:999},{janela:'1x2'},{fuso:'invalid'},{cameras:undefined},{fontesExtras:'Arial'}])
    assert.throws(()=>privacy.validarAjustesPrivacidade({...extras,...change}))
})
