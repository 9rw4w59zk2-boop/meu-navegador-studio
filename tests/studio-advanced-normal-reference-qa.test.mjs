import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';

const {outputFiles}=await build({entryPoints:['src/shared/advanced/privacidade.ts'],
  bundle:true,platform:'node',format:'cjs',packages:'external',write:false});
const m={exports:{}};
new Function('module','exports','require',outputFiles[0].text)(m,m.exports,createRequire(import.meta.url));
const {AJUSTES_REFERENCIA_NORMAL,identidadeDaPredefinicao}=m.exports;

test('perfil QA avançado conserva opções da referência Normal',()=>{
  const identity=identidadeDaPredefinicao({...AJUSTES_REFERENCIA_NORMAL},false);
  assert.equal(identity.mode,'manual');
  assert.deepEqual(identity.noise,['canvas','audio']);
  assert.equal(identity.maskWebgl,true);
  assert.equal(identity.graphics,undefined);
  assert.equal(identity.fonts,undefined);
  assert.equal(identity.webRTC,'altered');
});

test('referência do Normal não altera seleção de catálogo nem hardware',()=>{
 const selected={mode:'manual',id:'dolphin-0011',source:'expanded'};
 const before={catalog:selected,privacidade:'anonimo'};
 const after={...before,privacidade:'personalizada',ajustesPrivacidade:{...AJUSTES_REFERENCIA_NORMAL}};
 assert.deepEqual(after.catalog,selected);
 const identity=identidadeDaPredefinicao(after.ajustesPrivacidade,false);
 assert.equal(identity.hardware,undefined);
 assert.equal(identity.display,undefined);
});
