import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {transform} from 'esbuild';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
async function filesAt(directory){
  const entries=await fs.readdir(directory,{withFileTypes:true});
  const children=await Promise.all(entries.map(item=>item.isDirectory()?filesAt(path.join(directory,item.name)):Promise.resolve([path.join(directory,item.name)])));
  return children.flat();
}
const frontend=(await filesAt(path.join(root,'src/renderer/advanced'))).filter(file=>/\.tsx?$/.test(file));
const compiled=await Promise.all(frontend.map(async file=>({file,source:await fs.readFile(file,'utf8')})).map(async promise=>{
  const item=await promise;
  return {...item,code:(await transform(item.source,{loader:item.file.endsWith('tsx')?'tsx':'ts',target:'es2022',jsx:'automatic'})).code};
}));

async function loadContract(){
  const source=await fs.readFile(path.join(root,'src/shared/advanced/contract.ts'),'utf8');
  const {code}=await transform(source,{loader:'ts',format:'esm',target:'es2022'});
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}
const contract=await loadContract();
function literalArguments(code,name){
  // esbuild has removed TypeScript generic parameters. Conditional first arguments
  // are included; variable arguments are handled by the explicit helper call sites.
  const result=[];
  const calls=new RegExp(`\\b${name}\\(\\s*([^,)]*)`,'g');
  for(const match of code.matchAll(calls))for(const quoted of match[1].matchAll(/"(?:[^"\\]|\\.)*"/g))result.push(JSON.parse(quoted[0]));
  return result;
}

test('all Advanced UI calls and dynamic helper choices belong to the backend action contract',()=>{
  const actions=new Set(contract.ADVANCED_ACTIONS);
  assert(actions.size>80,'the complete Advanced backend action catalog must be present');
  const calls=[];
  for(const item of compiled){
    calls.push(...literalArguments(item.code,'chamar').map(name=>({name,file:item.file})));
    if(item.file.endsWith('AdvancedWorkspace.tsx'))calls.push(...literalArguments(item.code,'run').map(name=>({name,file:item.file})));
  }
  assert(new Set(calls.map(call=>call.name)).size>75,'the check must cover the complete port, not a single panel');
  const missing=calls.filter(call=>!actions.has(call.name)).map(call=>`${path.relative(root,call.file)}: ${call.name}`);
  assert.deepEqual(missing,[],'every visible action must have a backend implementation');
});

test('all Advanced subscriptions use events explicitly allowed by the backend',()=>{
  const allowed=new Set(contract.ADVANCED_EVENTS);
  const subscriptions=compiled.flatMap(item=>literalArguments(item.code,'ouvir').map(name=>({name,file:item.file})));
  assert(new Set(subscriptions.map(item=>item.name)).size>=9);
  assert.deepEqual(subscriptions.filter(item=>!allowed.has(item.name)).map(item=>`${path.relative(root,item.file)}: ${item.name}`),[]);
});

test('Advanced controls use the scoped bridge and do not reload the Studio on target changes',()=>{
  const combined=compiled.map(item=>item.source).join('\n');
  assert.doesNotMatch(combined,/desktop\.(?:profiles|compatibilityEngine)\b/,'Normal profile mutation API must not be used by Advanced');
  assert.doesNotMatch(combined,/(?:window\.)?location\.(?:reload|assign|replace)\s*\(/,'changing Advanced target must not reload or destroy the Normal workspace');
  assert.doesNotMatch(combined,/testarDolphin|tokenDolphin|portaLocalDolphin|suno(?:Gerar|Conectar|Config)/i);
});
