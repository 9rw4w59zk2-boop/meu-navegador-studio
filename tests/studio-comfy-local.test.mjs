import test from 'node:test';
import assert from 'node:assert/strict';
import {comfyBase,validateWorkflow,getOutputs,validId} from '../src/main/studio/comfy-local.mjs';
test('somente portas ComfyUI locais permitidas',()=>{assert.equal(comfyBase(8188),'http://127.0.0.1:8188');assert.throws(()=>comfyBase('8188'));assert.throws(()=>comfyBase(80));});
test('formato API válido e rejeição de grafos inválidos',()=>{assert.deepEqual(validateWorkflow('{"1":{"class_type":"SaveImage","inputs":{}}}'),{'1':{class_type:'SaveImage',inputs:{}}});for(const v of ['{}','null','[]','{"nodes":[]}','{"1":{"class_type":"X","inputs":[]}}'])assert.throws(()=>validateWorkflow(v));});
test('saídas restritas a mídia e sem caminhos ascendentes',()=>{assert.deepEqual(getOutputs({outputs:{x:{images:[{filename:'ok.png',subfolder:'Studio',type:'output'},{filename:'../no.png',subfolder:'',type:'output'},{filename:'bad.mp4',subfolder:'../',type:'output'},{filename:'temp.png',subfolder:'',type:'temp'}]}}}),[{filename:'ok.png',subfolder:'Studio',type:'output'}]);assert.equal(validId('abc-1'),true);assert.equal(validId('../a'),false);});
