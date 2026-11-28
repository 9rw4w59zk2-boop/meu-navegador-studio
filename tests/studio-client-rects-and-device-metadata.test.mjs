import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build} from 'esbuild';

async function moduleFrom(entry) {
  const result=await build({entryPoints:[entry],bundle:true,platform:'node',format:'esm',write:false,logLevel:'silent'});
  return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
}
const identity=await moduleFrom('src/shared/identity.ts');
const privacy=await moduleFrom('src/shared/advanced/privacidade.ts');
const extension=await moduleFrom('src/main/client-rects-extension.ts');
const base={version:1,mode:'manual',languages:['fr-FR'],referenceTimeZone:'Europe/Paris',webRTC:'altered'};

test('retém Noise de Client Rects, MAC e nome como opções salvas',()=>{
  const prefs=identity.validateIdentity({...base,clientRectsNoise:true,macAddress:'02:0a:bb:10:20:30',deviceName:'meu-studio'});
  assert.equal(prefs.clientRectsNoise,true);
  assert.equal(prefs.macAddress,'02:0A:BB:10:20:30');
  assert.equal(prefs.deviceName,'MEU-STUDIO');
  assert.equal(privacy.identidadeDaPredefinicao({...privacy.AJUSTES_DESLIGADOS,identidadeNormal:prefs},false).macAddress,prefs.macAddress);
  assert.equal(privacy.identidadeDaPredefinicao({...privacy.AJUSTES_DESLIGADOS,identidadeNormal:prefs},false).clientRectsNoise,true);
});
test('predefinição Avançado converte controles diretos e migra configurações antigas',()=>{
  const direct=privacy.identidadeDaPredefinicao({...privacy.AJUSTES_DESLIGADOS,clientRects:'noise',enderecoMac:'02:33:22:11:00:AA',nomeDispositivo:'STUDIO-N1'},false);
  assert.equal(direct.clientRectsNoise,true);
  assert.equal(direct.macAddress,'02:33:22:11:00:AA');
  assert.equal(direct.deviceName,'STUDIO-N1');
  const {clientRects,...old}=privacy.AJUSTES_DESLIGADOS;
  assert.equal(privacy.validarAjustesPrivacidade(old).clientRects,'off');
  assert.equal(privacy.identidadeDaPredefinicao(privacy.AJUSTES_DESLIGADOS,false).mode,'automatic');
});
test('MAC e nome fora do padrão são recusados, sem alteração de rede real',()=>{
  for(const mac of ['FF:FF:FF:FF:FF:FF','01:00:00:00:00:00','00:00:00:00:00:00','invalid','00:ff:01'])
    assert.throws(()=>identity.validateIdentity({...base,macAddress:mac}),/MAC/);
  for(const deviceName of ['some device','Name!','with-ends-','a'.repeat(16),'123456789'])
    assert.throws(()=>identity.validateIdentity({...base,deviceName}),/dispositivo/i);
});
test('extensão MV3 é local, inicia no MAIN world e suporta alternar Noise/Off',async()=>{
  const folder=await mkdtemp(join(tmpdir(),'studio-rects-test-'));
  try {
    assert.equal(await extension.prepareClientRectsExtension(folder,false),undefined);
    const path=await extension.prepareClientRectsExtension(folder,true);
    const manifest=JSON.parse(await readFile(join(path,'manifest.json'),'utf8'));
    assert.equal(manifest.manifest_version,3);
    assert.equal(manifest.content_scripts[0].world,'MAIN');
    assert.equal(manifest.content_scripts[0].run_at,'document_start');
    assert.equal(manifest.content_scripts[0].all_frames,true);
    const script=await readFile(join(path,'client-rects.js'),'utf8');
    assert.match(script,/getBoundingClientRect/);
    assert.match(script,/getClientRects/);
    assert.equal(await extension.prepareClientRectsExtension(folder,false),path);
    assert.doesNotMatch(await readFile(join(path,'client-rects.js'),'utf8'),/getBoundingClientRect/);
  } finally { await rm(folder,{recursive:true,force:true}); }
});
