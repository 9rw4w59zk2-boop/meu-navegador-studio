import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';

async function load(entry) {
  const {outputFiles} = await build({entryPoints:[entry],bundle:true,write:false,platform:'node',format:'esm',packages:'external',logLevel:'silent'});
  return import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'));
}
const {normalizeSite} = await load('src/shared/advanced/site-url.ts');
const validation = await load('src/main/advanced/validation.ts');
const {siteFavorito,configuracaoFavorito} = await load('src/shared/advanced/favoritos.ts');

test('a bare site becomes canonical HTTPS without rewriting path, query or fragment',()=>{
  const examples = new Map([
    ['www.google.com.br','https://www.google.com.br/'],
    [' example.com/path?q=a%20b#part ','https://example.com/path?q=a%20b#part'],
    ['EXAMPLE.COM:8443/a','https://example.com:8443/a'],
    ['bücher.example','https://xn--bcher-kva.example/'],
    ['localhost:8080/ready','https://localhost:8080/ready'],
    ['127.0.0.1:8080/ready','https://127.0.0.1:8080/ready'],
    ['[::1]:8080/ready','https://[::1]:8080/ready']
  ]);
  for(const [source,expected] of examples){assert.equal(normalizeSite(source),expected,source);assert.equal(normalizeSite(expected),expected,'normalization must be idempotent');}
});

test('explicit HTTP and legitimate intranet hosts remain supported',()=>{
  for(const source of ['http://127.0.0.1:8080/ready','http://[::1]:8080/ready','http://localhost:8080/','http://intranet:8080/path','https://intranet/'])assert.equal(normalizeSite(source),source);
  assert.equal(normalizeSite('HTTP://EXAMPLE.COM:80/'),'http://example.com/');
  assert.equal(normalizeSite('',true),'');assert.equal(normalizeSite('   ',true),'');
  assert.throws(()=>normalizeSite(''));assert.throws(()=>normalizeSite(undefined,true));
});

test('unsupported schemes, credentials and malformed syntax cannot become navigation URLs',()=>{
  const rejected=['javascript:alert(1)','data:text/html,hello','file:///C:/Windows','ftp://example.com','mailto:user@example.com','https:example.com','http:/example.com','//example.com','/example.com',
    'https://user:password@example.com','user:password@example.com','https://@example.com','https://example.com\\@evil.test','https://exa mple.com','example.com/a b','example.com/a\nb',
    'example.com\u0000','exa\u200bmple.com','https://%65xample.com','https://example.com:65536/','example.com:0','example.com:port'];
  for(const source of rejected)assert.throws(()=>normalizeSite(source),undefined,source);
});

test('invalid or ambiguous hosts are rejected instead of silently repaired',()=>{
  for(const source of ['endereco-incompleto','intranet','example..com','-bad.example','bad-.example','bad_host.example','.example.com','example.com..','256.1.1.1','127.1','2130706433','0177.0.0.1','0x7f000001','[::gg]','::1',`${'a'.repeat(64)}.example`])assert.throws(()=>normalizeSite(source),undefined,source);
  assert.equal(normalizeSite('https://example.com./'),'https://example.com./');
});

const options={quantidade:10,nomeBase:'Teste',comecarDe:1,modoProxy:'nenhum',tipoProxy:'http',etiqueta:'QA',sistema:'windows',site:'www.google.com.br',site2:'http://127.0.0.1:8787/ready'};
const id='31000000-0000-4000-8000-000000000001';
test('creation validation returns canonical arguments and keeps the caller draft intact',()=>{
  const before=structuredClone(options),valid=validation.validateCreation(options);
  assert.equal(valid.site,'https://www.google.com.br/');assert.equal(valid.site2,options.site2);assert.deepEqual(options,before);
  assert.equal(validation.validateCall('criarEmMassa',[options]).args[0].site,valid.site);
  assert.equal(validation.validateCall('iniciarCriacaoNoPc',['peer',options]).args[1].site,valid.site);
  assert.throws(()=>validation.validateCreation({...options,site2:'javascript:alert(1)'}));
  assert.throws(()=>validation.validateCreation({...options,site:'endereco-incompleto'}));
});

test('profile, bulk, favorite, reopening and global setting use the same canonical site',()=>{
  const expected='https://www.google.com.br/';
  assert.equal(validation.validateCall('definirSite',[id,'www.google.com.br']).args[1],expected);
  assert.equal(validation.validateCall('definirSite',[id,'']).args[1],'');
  assert.equal(validation.validateCall('alterarSitesEmMassa',[[id],'www.google.com.br']).args[1],expected);
  assert.equal(validation.validateCall('reabrirTodosEmNovoSite',['www.google.com.br']).args[0],expected);
  assert.equal(validation.validateCall('salvarFavoritoPerfil',['Teste','www.google.com.br',{site2:'example.org'}]).args[2].site2,'https://example.org/');
  assert.equal(siteFavorito('www.google.com.br'),expected);
  assert.equal(configuracaoFavorito({...options,site2:'example.org'}).site2,'https://example.org/');
  const current={siteInicial:'https://example.com/',apagarAoSair:false,etiquetaApagarAoSair:'QA',repoAtualizacao:'fixed'};
  assert.equal(validation.validateConfig({siteInicial:'www.google.com.br'},current).siteInicial,expected);
  assert.equal(current.siteInicial,'https://example.com/');
});
