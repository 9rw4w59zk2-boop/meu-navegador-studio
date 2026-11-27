import assert from 'node:assert/strict'
import test from 'node:test'
import {build} from 'esbuild'

const result = await build({
  stdin: {
    contents: `export * from './src/shared/advanced/privacidade';
      export { localNetworkPermissions, trackingPreferences } from './src/main/normal-preferences';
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

test('predefinições antigas mantêm política da rota e permissões existentes',()=>{
  const {rtc,localizacao,redeLocal,dnt,cookiesTerceiros,...legado}=mod.AJUSTES_DESLIGADOS
  assert.deepEqual(mod.validarAjustesPrivacidade(legado),mod.AJUSTES_DESLIGADOS)
  assert.equal(mod.identidadeDaPredefinicao(legado,true).webRTC,'proxyOnly')
  assert.throws(()=>mod.validarAjustesPrivacidade({...legado,rtc:'unknown'}))
})

test('bloqueios e permissões sobrevivem à serialização da predefinição',()=>{
  const ajustes={...mod.AJUSTES_DESLIGADOS,rtc:'blocked',localizacao:'block',graficos:'block'}
  const perfil=mod.identidadeDaPredefinicao(JSON.parse(JSON.stringify(ajustes)),false)
  assert.equal(perfil.webRTC,'blocked')
  assert.equal(perfil.geolocation,'block')
  assert.deepEqual(perfil.restrictions,['webgpu'])
  assert.throws(()=>mod.identidadeDaPredefinicao({...ajustes,rtc:'default'},true),/sem proxy/)
  assert.throws(()=>mod.identidadeDaPredefinicao({...ajustes,rtc:'proxyOnly'},false),/rota/)
})

test('restrição de rede local preserva permissões por origem e restaura os padrões anteriores', async t=>{
  const {mkdtemp,mkdir,writeFile,readFile,rm}=await import('node:fs/promises')
  const {tmpdir}=await import('node:os')
  const {join}=await import('node:path')
  const root=await mkdtemp(join(tmpdir(),'studio-permissoes-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  await mkdir(join(root,'Default'))
  const file=join(root,'Default','Preferences')
  const defaults={loopback_network:3,other:1}
  const original={profile:{default_content_setting_values:defaults}}
  await writeFile(file,JSON.stringify(original))
  await mod.localNetworkPermissions(root,true)
  const stored=JSON.parse(await readFile(file,'utf8')).profile.default_content_setting_values
  assert.deepEqual(stored,{other:1,local_network_access:2,local_network:2,loopback_network:2})
  await mod.localNetworkPermissions(root,true)
  await mod.localNetworkPermissions(root,false)
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')),original)
  original.profile.content_settings={exceptions:{local_network:{'https://site.invalid,*':{setting:1}}}}
  await writeFile(file,JSON.stringify(original))
  await assert.rejects(mod.localNetworkPermissions(root,true),/permissões por site/)
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')),original)
})

test('preferências de rastreamento restauram a base individual, inclusive após migração',async t=>{
  const {mkdtemp,mkdir,writeFile,readFile,rm}=await import('node:fs/promises');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const root=await mkdtemp(join(tmpdir(),'studio-tracking-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(join(root,'Default'));
  const file=join(root,'Default','Preferences');
  const original={profile:{cookie_controls_mode:2,other:true}};
  const read=async()=>JSON.parse(await readFile(file,'utf8'));
  await writeFile(file,JSON.stringify(original));
  await mod.trackingPreferences(root,true,true);
  await mod.trackingPreferences(root,true,true);
  assert.deepEqual(await read(),{enable_do_not_track:true,profile:{cookie_controls_mode:1,other:true}});
  await mod.trackingPreferences(root,undefined,false);
  assert.deepEqual(await read(),original);
  await writeFile(join(root,'privacy160-dnt-original'),'false');
  await writeFile(join(root,'privacy160-original-profile.cookie_controls_mode'),'0');
  await mod.trackingPreferences(root,true,true);
  await mod.trackingPreferences(root,undefined,false);
  assert.deepEqual(await read(),{enable_do_not_track:false,profile:{cookie_controls_mode:0,other:true}});
});

test('predefinição mantém as políticas nativas de interface e rejeita conflito com proxy',()=>{
  for(const rtc of ['default_public_interface_only','default_public_and_private_interfaces']){
    const prefs={...mod.AJUSTES_DESLIGADOS,rtc};
    assert.equal(mod.identidadeDaPredefinicao(prefs,false).webRTC,rtc);
    assert.throws(()=>mod.identidadeDaPredefinicao(prefs,true),/sem proxy/);
  }
});
