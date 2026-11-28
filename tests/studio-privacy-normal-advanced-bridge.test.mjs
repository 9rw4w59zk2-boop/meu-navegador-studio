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
  for(const change of [{cpu:999},{janela:'1x2'},{fuso:'invalid'},{cameras:-1},{audioSaidas:11},{fontesExtras:'Arial'}])
    assert.throws(()=>privacy.validarAjustesPrivacidade({...extras,...change}))
})

test('zero câmeras permite ajustar áudio e persiste na cópia do Normal',()=>{
  const copy=privacy.identidadeDaPredefinicao({...desligado,audioEntradas:1,audioSaidas:0},false)
  assert.equal(copy.virtualCameras,0)
  assert.deepEqual(copy.virtualAudio,{inputs:1,outputs:0})
  assert.deepEqual(privacy.identidadeDaPredefinicao({...desligado,identidadeNormal:JSON.parse(JSON.stringify(copy))},false),copy)
})

test('coordenadas por IP preservam consentimento e distinguem a incerteza do observador',async()=>{
  const {parseIpRegion}=await bundle('src/main/ip-region.ts')
  const {regionalIdentity}=await bundle('src/shared/advanced/profile-region.ts')
  const policy={zone:true,location:true,requireProxy:true,endpoint:'https://observer.invalid/'}
  const row={ip:'192.0.2.1',latitude:0,longitude:0,timezone:{id:'UTC'}}
  const read=extra=>parseIpRegion(JSON.stringify({...row,...extra}),policy)
  assert.equal(read({}).estimate.accuracy,null)
  assert.equal(read({}).position.accuracy,20_050_000)
  assert.deepEqual(read({accuracy:45000}).position,{latitude:0,longitude:0,accuracy:45000})
  assert.throws(()=>read({latitude:91}))
  assert.throws(()=>read({accuracy:-1}))
  const base={...normal,referenceTimeZone:null,ipRegion:policy}
  const auto=regionalIdentity(base,{mode:'proxy',zone:'',language:''},true)
  assert.equal(auto.ipRegion.location,true)
  assert.equal(auto.ipRegion.endpoint,policy.endpoint)
  const fixed=regionalIdentity(auto,{mode:'manual',zone:'Europe/Paris',language:'fr-FR'},true)
  assert.deepEqual(fixed.ipRegion,{...policy,zone:false})
  assert.equal(fixed.geolocation,'block')
})
