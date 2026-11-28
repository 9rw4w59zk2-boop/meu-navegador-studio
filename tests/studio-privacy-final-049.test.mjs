import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
async function load(file){
 const r=await build({entryPoints:[file],bundle:true,platform:'node',format:'cjs',write:false});
 const mod={exports:{}};
 new Function('module','exports',r.outputFiles[0].text)(mod,mod.exports);
 return mod.exports;
}
test('media labels consistent, empty until permission; deviceId unchanged',async()=>{
 const {installMediaDeviceLabelAlias}=await load('src/shared/media-label-runtime.ts');
 const prev=[globalThis.MediaDeviceInfo,globalThis.MediaStreamTrack];
 class Device{constructor(kind,text,id){this.kind=kind;this.text=text;this.deviceId=id;this.groupId='g';}
   get label(){return this.text;}
   toJSON(){return {kind:this.kind,deviceId:this.deviceId,groupId:this.groupId,label:this.text};}}
 class Track{constructor(kind,text,id){this.kind=kind;this.text=text;this.id=id;}
   get label(){return this.text;}getSettings(){return {deviceId:this.id}}}
 try{
  globalThis.MediaDeviceInfo=Device;globalThis.MediaStreamTrack=Track;
  installMediaDeviceLabelAlias('STUDIO-PC');
  const hidden=new Device('videoinput','','cam1');
  assert.equal(hidden.label,'');assert.equal(hidden.toJSON().label,'');
  const d=new Device('videoinput','Webcam','cam1');
  assert.match(d.label,/STUDIO-PC Camera /);
  assert.deepEqual(d.toJSON(),{kind:'videoinput',deviceId:'cam1',groupId:'g',label:d.label});
  assert.equal(new Track('video','Webcam','cam1').label,d.label);
  assert.equal(d.deviceId,'cam1');assert.equal(d.groupId,'g');
 }finally{globalThis.MediaDeviceInfo=prev[0];globalThis.MediaStreamTrack=prev[1];}
});
test('Client Rects: quantized visible and native hidden/empty/Range collapsed',async()=>{
 const {installClientRectsNoise}=await load('src/shared/client-rects-runtime.ts');
 const prev=[globalThis.Element,globalThis.Range];
 const geom=w=>({x:0,y:0,width:w,height:30,get left(){return this.x},get top(){return this.y},
  get right(){return this.x+this.width},get bottom(){return this.y+this.height}});
 class Element{constructor(w=170.046875,show=true){this.rect=geom(w);this.show=show;this.parentElement=null;}
  checkVisibility(){return this.show;}getBoundingClientRect(){return {...this.rect,left:this.rect.left,top:this.rect.top,right:this.rect.right,bottom:this.rect.bottom};}
  getClientRects(){return this.show?[this.getBoundingClientRect()]:[]}}
 class Range extends Element{constructor(collapsed=false){super();this.collapsed=collapsed;this.commonAncestorContainer=this;}}
 try{globalThis.Element=Element;globalThis.Range=Range;
  installClientRectsNoise(1234);
  const v=new Element();
  assert.equal(v.getBoundingClientRect().width,170);
  assert.equal(v.getClientRects()[0].width,170);
  assert.equal(new Element(0).getBoundingClientRect().width,0);
  assert.equal(new Element(170.046875,false).getBoundingClientRect().width,170.046875);
  assert.equal(new Range(true).getBoundingClientRect().width,170.046875);
 }finally{globalThis.Element=prev[0];globalThis.Range=prev[1];}
});
