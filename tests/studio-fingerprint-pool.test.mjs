import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile,mkdtemp,rm,mkdir,writeFile,realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';

async function load(entry){
  const {outputFiles}=await build({entryPoints:[entry],bundle:true,write:false,platform:'node',format:'cjs',packages:'external'});
  const m={exports:{}};
  new Function('module','exports','require',outputFiles[0].text)(m,m.exports,createRequire(import.meta.url));
  return m.exports;
}
const lib=await load('src/shared/fingerprint-pool.ts'),{ProfileStore}=await load('src/main/profile-store.ts');
const raw=await readFile('resources/fingerprints/dolphin-fingerprints-pool.json');
const rows=JSON.parse(raw).fingerprints;
const row=lib.decodeEntry(rows[0],'dolphin-0001');
const version='160.0.8176.0',ua=row.ua.replace(/Chrome\/\d+/,'Chrome/160');
const sample={version,ua,httpUA:ua,platform:'Win32',chPlatform:'Windows',httpPlatform:'Windows',architecture:'x86',fullVersion:version,httpFullVersion:version,
  gl1Vendor:row.vendor,gl1Renderer:row.renderer,glVendor:row.vendor,glRenderer:row.renderer,gl:row.gl,gpu:row.gpu,cpu:row.cpu,ram:row.ram,width:row.width,height:row.height,ratio:1,workWidth:1920,workHeight:1040};

test('importação integral preserva o original e decodifica os campos aninhados',()=>{
  assert.equal(createHash('sha256').update(raw).digest('hex'),'05b3937fc090e9f774aafdbc68c25865305cc9db4f135102d677b9505badd06b');
  assert.equal(rows.length,2000);
  for(const r of rows)assert.equal(Object.keys(lib.decodeEntry(r,'test').gpu.limits).length,31);
});
test('UA histórico aceita negociação nativa coerente e rejeita divergência HTTP',()=>{
  assert.deepEqual(lib.assessEntry(row,sample),[]);
  assert.ok(lib.assessEntry(row,{...sample,httpUA:row.ua}).includes('User-Agent'));
  assert.ok(lib.assessEntry(row,{...sample,httpFullVersion:'160.0.0.0'}).includes('Client Hints / plataforma'));
});
test('capacidades ausentes, insuficientes e adaptadores diferentes impedem confirmação integral',()=>{
  const limits={...row.gpu.limits,maxStorageBufferBindingSize:1};delete limits.maxInterStageShaderComponents;
  const reasons=lib.assessEntry(row,{...sample,glRenderer:'Outro modelo',gpu:{...row.gpu,limits}});
  assert.ok(reasons.includes('WebGL · adaptador diferente'));
  assert.ok(reasons.includes('WebGPU · limite indisponível: maxInterStageShaderComponents'));
  assert.ok(reasons.includes('WebGPU · capacidade inferior: maxStorageBufferBindingSize'));
});
test('adaptação no 160 usa limites internos e conserva escolhas explícitas de privacidade',()=>{
  const native={cpu:16,ram:16,width:2560,height:1440},target={cpu:4,ram:8,width:1920,height:1080};
  const policy={version:1,mode:'manual',webRTC:'blocked',languages:['pt-BR'],referenceTimeZone:null,noise:['canvas','audio'],fonts:'reduced'};
  const graphics={vendor:'Google Inc. (Intel)',renderer:'ANGLE (Intel)',unmaskedVendor:'Google Inc. (Intel)',unmaskedRenderer:'ANGLE (Intel)'};
  const saved=lib.applyPoolHardware(policy,target,native);
  assert.deepEqual(saved.hardware,{cpu:4,memory:8});assert.equal(saved.display.layout.screen,'1920x1080');
  assert.deepEqual(saved.languages,policy.languages);assert.equal(saved.webRTC,'blocked');
  assert.equal(saved.maskWebgl,undefined);assert.equal(saved.webglLabels,undefined);assert.equal(saved.graphics,undefined);
  assert.deepEqual(saved.noise,policy.noise);assert.equal(saved.fonts,policy.fonts);assert.equal(saved.fullUserAgent,undefined);
  const explicit=lib.applyPoolHardware({...policy,maskWebgl:true,webglLabels:graphics},target,native);
  assert.deepEqual(explicit.webglLabels,graphics);assert.equal(explicit.maskWebgl,true);
  // Catalog wins over privacy "restricted" hardware instead of failing the batch.
  const overridden=lib.applyPoolHardware({...policy,hardware:'restricted'},target,native);
  assert.deepEqual(overridden.hardware,{cpu:4,memory:8});
  const different={...sample,cpu:32,ram:32,width:3440,height:1440};
  assert.ok(lib.assessEntry(row,different,false).length);assert.deepEqual(lib.assessEntry(row,different,true),[]);
});
test('referência de CPU/RAM conserva a tela manual durante a criação automática',()=>{
  const native={cpu:16,ram:16,width:2560,height:1440};
  const hardware={...native,cpu:4,ram:8};
  for(const display of [
    {screen:'layout',layout:{screen:'1920x1080',viewport:'1280x720'},scale:null,size:null},
    {screen:'workArea',scale:null,size:null},
    {screen:'monitor',scale:1.25,size:null},
  ]){
    const base={version:1,mode:'manual',webRTC:'inherit',languages:[],referenceTimeZone:null,display};
    const saved=lib.applyPoolHardware(base,hardware,native);
    assert.deepEqual(saved.display,display);
    assert.deepEqual(saved.hardware,{cpu:4,memory:8});
    assert.throws(()=>lib.applyPoolHardware(base,{...hardware,width:1600},native),/diverge/);
  }
});
test('seleção manual e lote de referências elegíveis permitem reutilização somente após esgotar IDs',()=>{
  const pool={eligible:Array.from({length:15},(_,i)=>({id:'id'+i,configuration:'caps-'+i}))};
  const selected=lib.selectEntries(pool,{mode:'auto'},10);assert.equal(new Set(selected).size,10);
  assert.equal(new Set(lib.selectEntries({eligible:[pool.eligible[0],{...pool.eligible[0],id:'outra-origem'}]},{mode:'auto'},2)).size,2);
  assert.deepEqual(lib.selectEntries(pool,{mode:'manual',id:'id2'},1),['id2']);
  assert.equal(lib.selectEntries(pool,{mode:'auto'},16).length,16);
  for(const [choice,n] of [[{mode:'manual',id:'inexistente'},1],[{mode:'manual',id:'id1'},2]])
    assert.throws(()=>lib.selectEntries(pool,choice,n));
});
test('referências por UUID sobrevivem ao reinício nos dois catálogos e em perfil de compatibilidade',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'studio-catalog-test-'));
  try{for(const workspace of ['normal','advanced']){
    const path=join(dir,workspace+'.sqlite'),receipt={id:'dolphin-0001',sha256:createHash('sha256').update(raw).digest('hex'),version,windowSize:'1200x800'};
    let s=new ProfileStore(path,workspace);
    let id,legacy,compat;
    try{legacy=s.create({name:'Anterior',group:'',home:''});id=s.create({engine:'privacy160',name:'Novo',group:'',home:''},i=>s.recordCatalog(i,receipt));
      s.newCompatibilityProfile('Compat','','qa159',false,false,{mode:'inherit'},receipt);
      compat=s.compatibilityProfiles('qa159')[0].id;
    }finally{s.close();}
    s=new ProfileStore(path,workspace);
    try{assert.equal(s.list().find(x=>x.id===legacy).catalogReference,undefined);
      assert.equal(s.list().find(x=>x.id===id).catalogReference,receipt.id);
      assert.equal(s.compatibilityProfiles('qa159').find(x=>x.id===compat).catalogReference,receipt.id);
      assert.equal(s.compatibilityProfiles('qa159').find(x=>x.id===compat).windowSize,'1200x800');
      const copy=s.duplicate(id);assert.equal(s.list().find(x=>x.id===copy).catalogReference,receipt.id);
    }finally{s.close();}
  }}finally{await rm(dir,{recursive:true});}
});
test('projeção mantém capacidades medidas, identifica limites ausentes e agrupa tamanhos equivalentes',()=>{
  const original={...rows[0],screen:{...rows[0].screen,width:3840,height:2160}};
  const copy=structuredClone(original);
  const gpu={...sample.gpu,limits:{...sample.gpu.limits,maxStorageBufferBindingSize:1024}};
  delete gpu.limits.maxInterStageShaderComponents;
  const m={...sample,gpu,workWidth:1920,workHeight:1080};
  const pool=lib.assessPool([original,copy,{...copy,os:'linux'},{}],m,true);
  assert.deepEqual(original,copy);assert.equal(pool.originalMatches,0);
  assert.equal(pool.eligible.length,2);assert.equal(pool.distinct,1);
  assert.equal(pool.eligible[0].windowSize,'1920x1080');
  const third={...original,screen:{...original.screen,width:1280,height:720}};
  const layouts=lib.assessPool([original,third],m,true);
  assert.equal(layouts.distinctWindows,2);assert.equal(layouts.distinct,1);
  assert.equal(new Set(lib.selectEntries(layouts,{mode:'auto'},2)).size,2);
  assert.ok(pool.records[0].originalDifferences.includes('WebGPU · capacidade inferior: maxStorageBufferBindingSize'));
  assert.equal(pool.measured.gpu.limits.maxStorageBufferBindingSize,1024);
  assert.equal(pool.measured.gpu.limits.maxInterStageShaderComponents,undefined);
  assert.equal(new Set(lib.selectEntries(pool,{mode:'auto'},2)).size,2);
  assert.equal(lib.assessPool([original],{...m,httpUA:'inválido'},true).eligible.length,0);
  assert.equal(lib.assessPool([original],{...m,workWidth:320},true).eligible.length,0);
});
test('tamanho real de janela conserva as políticas e rejeita preferências incompatíveis',()=>{
  const policy={version:1,mode:'manual',languages:[],referenceTimeZone:null,webRTC:'blocked',graphics:'reduced',hardware:{cpu:4,memory:null}};
  const result=lib.applyCatalogWindow(policy,'1280x720');
  assert.deepEqual(result.hardware,policy.hardware);assert.equal(result.graphics,'reduced');
  assert.equal(result.display.screen,'monitor');assert.equal(result.display.size,'1280x720');
  assert.throws(()=>lib.applyCatalogWindow(result,'1600x900'));
  assert.throws(()=>lib.applyCatalogWindow({...policy,launchFlags:['--start-maximized']},'1280x720'));
});
test('limites individuais respeitam os modos importados, o motor e a capacidade medida mesmo quando o gráfico diverge',()=>{
  const m={...sample,cpu:20,ram:32,glRenderer:'outro',gpu:null};
  const result=lib.assessPool(rows,m,true,true);
  assert.equal(result.manualRecords,1903);assert.equal(result.manualPairs,10);
  assert.equal(result.eligible.filter(e=>e.manual.issues.length).length,97);
  assert.equal(result.supportsIndividualHardware,true);
  const managed=lib.assessPool(rows,m,false,false);
  assert.equal(managed.supportsIndividualHardware,false);
  assert.equal(managed.manualRecords,0);
  const manual={...row,cpu:12,ram:8,cpuMode:'manual',memoryMode:'manual'};
  assert.deepEqual(lib.manualFieldPlan(manual,m,true).limits,{cpu:12,memory:8});
  for(const [entry,native] of [[{...manual,cpuMode:'real'},m],[{...manual,memoryMode:'real'},m],[manual,{...m,cpu:6}],[manual,{...m,ram:4}]]){
    assert.equal(lib.manualFieldPlan(entry,native,true).limits,undefined);
  }
});
test('lote automático do Avançado escolhe 10 registros distintos sem inventar WebGL',()=>{
  const m={...sample,cpu:20,ram:32,gl1Vendor:'nativo',gl1Renderer:'nativo',glVendor:'nativo',glRenderer:'nativo',gl:{},gpu:null};
  const pool=lib.assessPool(rows,m,false,true);
  assert.equal(pool.manualPairs,10);
  assert.equal(pool.distinct,10);
  assert.ok(pool.eligible.filter(e=>e.hardware).length>=10);
  const selected=lib.selectEntries(pool,{mode:'auto'},10);
  assert.equal(selected.length,10);
  assert.equal(new Set(selected).size,10);
  const pairs=new Set(selected.map(id=>{
    const entry=pool.eligible.find(e=>e.id===id);
    assert.ok(entry?.hardware);
    assert.ok(entry.manual.limits);
    assert.ok(entry.graphics?.unmaskedRenderer);
    assert.equal(entry.hardware.cpu,entry.manual.limits.cpu);
    assert.equal(entry.hardware.ram,entry.manual.limits.memory);
    return entry.hardware.cpu+'/'+entry.hardware.ram;
  }));
  assert.ok(pairs.size>=1 && pairs.size<=10);
  // IDs distintos podem compartilhar CPU/RAM; não exigir 10 pares distintos.
  // Window-only differences must not inflate distinct hardware identities.
  const samePair=pool.eligible.filter(e=>e.manual.limits?.cpu===4&&e.manual.limits?.memory===8);
  assert.ok(samePair.length>1);
  assert.equal(new Set(samePair.map(e=>e.configuration)).size,1);
});
test('região manual preserva políticas e região automática exige rota; resposta só com IP permite aviso',async()=>{
  const {regionalIdentity}=await load('src/shared/advanced/profile-region.ts');
  const {proxyRegionSummary}=await load('src/main/proxy-region-summary.ts');
  const base={version:1,mode:'manual',languages:[],referenceTimeZone:null,webRTC:'blocked',graphics:'reduced'};
  assert.throws(()=>regionalIdentity(base,{mode:'proxy',language:'',zone:''},false));
  assert.equal(regionalIdentity(base,{mode:'proxy',language:'en',zone:''},true).ipRegion.requireProxy,true);
  const fixed=regionalIdentity(base,{mode:'manual',language:'pt-PT',zone:'Europe/Lisbon'},false);
  assert.deepEqual(fixed.languages,['pt-PT']);assert.equal(fixed.graphics,'reduced');assert.equal(fixed.webRTC,'blocked');
  const r=proxyRegionSummary({ip:'192.0.2.10',country_code:'CL',country:'Chile',timezone:{id:'America/Santiago'}});
  assert.equal(r.fuso,'America/Santiago');assert.equal(r.idioma,'es-CL');
  assert.equal(proxyRegionSummary({ip:'192.0.2.10'}).fuso,undefined);
  assert.throws(()=>proxyRegionSummary({ip:'invalid'}));
});

test('migração mantém a origem, reaproveita apenas a cópia identificada e recusa dados de outro motor ou chave vinculada',async()=>{
  const {prepareLegacyCopy}=await load('src/main/legacy-chromium-profile.ts');
  const root=await mkdtemp(join(await realpath(process.env.STUDIO_QA_ROOT||tmpdir()),'studio-migrate-unit-'));
  const id='b5896587-0906-4d8a-8a1e-a354c6bb93d6';
  const old='privacy159-159.0.8154.33-b4bc6c1db7ebbde4-private',target='privacy160-160.0.8176.0-a5532b662e20d86e';
  const source=join(root,'compatibility-profiles',old,id);
  const migrate=()=>prepareLegacyCopy(root,old,target,id,async()=>{});
  try{
    await mkdir(join(source,'Default'),{recursive:true});
    const state=join(source,'Local State'),last=join(source,'Last Version');
    await writeFile(last,'161.0.0.0');await assert.rejects(migrate(),/versão dos dados/);
    await writeFile(last,'159.0.8154.33');await assert.rejects(migrate(),/Local State ausente/);
    await writeFile(state,JSON.stringify({os_crypt:{app_bound_encrypted_key:'fixture'}}));
    await assert.rejects(migrate(),/vincula a chave/);
    await writeFile(state,'{}');await writeFile(join(source,'Default','teste'),'original');
    await assert.rejects(prepareLegacyCopy(root,old,target,id,async()=>{throw Error('em uso');}),/em uso/);
    const folder=await migrate();
    assert.equal(await readFile(join(folder,'Default','teste'),'utf8'),'original');
    await writeFile(join(folder,'Default','teste'),'editado');
    assert.equal(await migrate(),folder);
    assert.equal(await readFile(join(folder,'Default','teste'),'utf8'),'editado');
    assert.equal(await readFile(join(source,'Default','teste'),'utf8'),'original');
    await writeFile(join(folder,'.studio-migration.json'),'{}');
    await assert.rejects(migrate(),/destino/);
  }finally{if(process.env.STUDIO_QA_KEEP!=='1')await rm(root,{recursive:true,force:true});}
});
