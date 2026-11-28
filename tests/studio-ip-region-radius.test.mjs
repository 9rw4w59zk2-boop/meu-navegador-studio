import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';

const result=await build({entryPoints:['src/main/ip-region.ts'],bundle:true,
  platform:'node',format:'cjs',write:false});
const mod={exports:{}};
new Function('module','exports','require',result.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url));
const {parseIpRegion}=mod.exports;
const policy={endpoint:'https://observer.test/',zone:true,location:true,proxyLocale:true};

test('ipwho.is sem raio mantém coordenadas apenas como estimativa',()=>{
  const v=parseIpRegion(JSON.stringify({ip:'203.0.113.45',latitude:51.5,longitude:-0.1,
    country_code:'GB',timezone:{id:'Europe/London'}}),policy);
  assert.equal(v.ip,'203.0.113.45');
  assert.equal(v.position,undefined);
  assert.deepEqual(v.estimate,{latitude:51.5,longitude:-0.1,accuracy:null});
  assert.equal(v.zone,'Europe/London'); assert.equal(v.locale,'en-GB');
});
test('GeoIP2 City converte raio documentado de quilômetros para metros',()=>{
  const v=parseIpRegion(JSON.stringify({
    traits:{ip_address:'203.0.113.45'},country:{iso_code:'GB'},
    location:{latitude:51.5,longitude:-0.1,time_zone:'Europe/London',accuracy_radius:25}
  }),policy);
  assert.deepEqual(v.position,{latitude:51.5,longitude:-0.1,accuracy:25000});
  assert.equal(v.zone,'Europe/London');assert.equal(v.country,'GB');
});
test('observador com accuracy em metros permanece inalterado',()=>{
  const v=parseIpRegion(JSON.stringify({ip:'198.51.100.10',latitude:42.44,longitude:19.26,
    accuracy:45000,timezone:'Europe/Podgorica',country_code:'ME'}),policy);
  assert.deepEqual(v.position,{latitude:42.44,longitude:19.26,accuracy:45000});
});
test('não mistura IPs ou inventa raio, rejeita unidade incorreta',()=>{
  assert.throws(()=>parseIpRegion(JSON.stringify({ip:'203.0.113.1',traits:{ip_address:'203.0.113.2'},location:{latitude:1,longitude:2,accuracy_radius:30}}),policy),/IP inconsistente/);
  assert.throws(()=>parseIpRegion(JSON.stringify({ip:'203.0.113.1',location:{latitude:1,longitude:2,accuracy_radius:'25'}}),policy),/raio GeoIP2/);
  assert.throws(()=>parseIpRegion(JSON.stringify({ip:'203.0.113.1',location:{latitude:1,longitude:2,accuracy_radius:30000}}),policy),/precisão inválida/);
});
test('sem precisão mas com fuso do proxy não bloqueia navegação',()=>{
  const v=parseIpRegion(JSON.stringify({ip:'198.51.100.10',latitude:51.5,longitude:-0.1,
    country_code:'GB',timezone:'Europe/London'}),policy);
  assert.equal(v.position,undefined);assert.equal(v.zone,'Europe/London');
});

test('content types do serviço regional incluem GeoIP2 e rejeitam HTML',async()=>{
  const output=await build({entryPoints:['src/main/normal-region.ts'],bundle:true,
    platform:'node',format:'cjs',write:false});
  const m={exports:{}};
  new Function('module','exports','require',output.outputFiles[0].text)(m,m.exports,createRequire(import.meta.url));
  const accepts=m.exports.isRegionJsonContentType;
  assert.equal(accepts('application/json; charset=utf-8'),true);
  assert.equal(accepts('application/vnd.maxmind.com-city+json; charset=UTF-8; version=2.1'),true);
  assert.equal(accepts('application/vnd.maxmind.com-insights+json'),true);
  assert.equal(accepts('text/html'),false);
});
