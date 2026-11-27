import assert from 'node:assert/strict'
import test from 'node:test'
import {build} from 'esbuild'

const result=await build({
  stdin:{contents:"export * from './src/shared/advanced/privacidade'; export * from './src/shared/identity'; export * from './src/shared/port-protection';",resolveDir:process.cwd(),loader:'ts'},
  bundle:true,platform:'node',format:'esm',write:false,logLevel:'silent'
})
const lib=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'))
const basic={...lib.AJUSTES_DESLIGADOS}

test('WebRTC Altered ativa restrição UDP nativa, não finge IP anunciado',()=>{
  const identity=lib.identidadeDaPredefinicao({...basic,rtc:'altered'},false)
  assert.equal(identity.webRTC,'altered')
  assert.equal(lib.nativeRtcPolicy(identity.webRTC,false),'disable_non_proxied_udp')
  assert.equal(lib.nativeRtcPolicy(identity.webRTC,true),'disable_non_proxied_udp')
})

test('WebRTC manual usa exclusivamente políticas que o Chromium suporta',()=>{
  const identity=lib.identidadeDaPredefinicao({...basic,rtc:'default_public_interface_only'},false)
  assert.equal(lib.nativeRtcPolicy(identity.webRTC,false),'default_public_interface_only')
  assert.throws(()=>lib.assertRouteCompatible(identity,true),/proxy exige restrição de UDP/i)
  assert.equal(lib.identidadeDaPredefinicao({...basic,rtc:'blocked'},false).webRTC,'blocked')
})

test('portas protegidas passam do Normal ao Avançado, sem perder valores',()=>{
  const source=lib.validateIdentity({version:1,mode:'manual',languages:['pt-BR'],webRTC:'proxyOnly',referenceTimeZone:null,protectedPorts:[5900,3389,7070]})
  const advanced=lib.identidadeDaPredefinicao({...basic,identidadeNormal:source},true)
  assert.deepEqual(advanced.protectedPorts,[3389,5900,7070])
  assert.deepEqual(lib.identidadeDaPredefinicao({...basic,portasProtegidas:[5900,3389]},true).protectedPorts,[3389,5900])
})

test('portas protegidas não são aceitas sem proxy',()=>{
  const settings=lib.identidadeDaPredefinicao({...basic,portasProtegidas:[3389]},true)
  assert.throws(()=>lib.assertRouteCompatible(settings,false),/exige proxy configurado/i)
  assert.doesNotThrow(()=>lib.assertRouteCompatible(settings,true))
})

test('valida número de portas e proíbe duplicação',()=>{
  for(const value of [[0],[65536],[443,443],[-1],['3389'],Array.from({length:65},(_,i)=>i+1)]){
    assert.throws(()=>lib.validateProtectedPorts(value),/Portas protegidas/)
  }
  assert.equal(lib.portIsProtected(3389,[3389,5900]),true)
  assert.equal(lib.portIsProtected(443,[3389,5900]),false)
})

test('predefinições antigas continuam sem campos novos',()=>{
  assert.deepEqual(lib.validarAjustesPrivacidade(basic),basic)
  assert.deepEqual(lib.identidadeDaPredefinicao(basic,false),{version:1,mode:'automatic'})
})
