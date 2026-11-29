import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {build} from 'esbuild';

const engine=readFileSync('src/main/external-engine.ts','utf8');
async function load(){
  const {outputFiles}=await build({entryPoints:['src/main/ip-region.ts'],bundle:true,write:false,platform:'node',format:'cjs'});
  const m={exports:{}};
  new Function('module','exports','require',outputFiles[0].text)(m,m.exports,createRequire(import.meta.url));
  return m.exports;
}
test('Colômbia: IP colombiano aplica es-CO e America/Bogota',async()=>{
  const {parseIpRegion}=await load();
  const policy={endpoint:'https://ipwho.is/',zone:true,location:false,proxyLocale:true,requireProxy:true};
  const input=JSON.stringify({success:true,ip:'167.0.52.194',country_code:'CO',languages:'es',
    timezone:{id:'America/Bogota'},latitude:7.06528,longitude:-73.8547});
  const result=parseIpRegion(input,policy);
  assert.equal(result.locale,'es-CO');
  assert.equal(result.zone,'America/Bogota');
  assert.equal(result.country,'CO');
});
test('Normal e Avançado obtêm efetivamente a mesma região ANTES de iniciar a navegação',()=>{
  assert.match(engine,/private async effectiveRegion\(id:string,requested:IdentitySettings\)/);
  assert.match(engine,/const \{effective,region\}=await this\.effectiveRegion\(id,identity\)/);
  assert.match(engine,/const \{effective,region,observer\}=await this\.effectiveRegion\(id,meta\.requested\)/);
  assert.match(engine,/languages:\[result\.locale\],referenceTimeZone:result\.zone/);
  assert.match(engine,/endpoint:'https:\/\/ipwho\.is\/',zone:true/);
  assert.match(engine,/if\(!result\.zone \|\| !result\.locale \|\| !result\.country\)/);
});
test('o armazenamento de perfis e fingerprints não é alterado pelo ajuste regional',()=>{
  assert.doesNotMatch(engine,/this\.store\.setIdentity\([^)]*result\.locale/);
  assert.doesNotMatch(engine,/this\.store\.recordCatalog\([^)]*result\.locale/);
});
