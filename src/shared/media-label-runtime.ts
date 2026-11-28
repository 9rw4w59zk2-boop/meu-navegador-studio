/**
 * Only labels visible AFTER media permission are changed; origin-scoped IDs,
 * empty labels, real hardware and permissions remain intact.
 * This is NOT a Windows hostname or network MAC change.
 */
export function installMediaDeviceLabelAlias(alias:string):void {
  if(!/^[A-Za-z0-9-]{1,15}$/.test(alias))return;
  function suffix(value:string):string {
    let hash=2166136261;
    for(let i=0;i<value.length;i++)hash=Math.imul(hash^value.charCodeAt(i),16777619);
    return (hash>>>0).toString(36).slice(0,4).toUpperCase();
  }
  function label(kind:string,id:string):string {
    const category=kind==='videoinput'?'Camera':kind==='audioinput'?'Microphone':
      kind==='audiooutput'?'Speaker':'Device';
    return alias+' '+category+' '+suffix(kind+'|'+id);
  }
  if(typeof MediaDeviceInfo!=='undefined') {
    const proto=MediaDeviceInfo.prototype,native=Object.getOwnPropertyDescriptor(proto,'label');
    if(native?.get&&native.configurable){
      const read=native.get;
      try{Object.defineProperty(proto,'label',{configurable:true,enumerable:native.enumerable,
        get:function(this:MediaDeviceInfo):string{
          const real=read.call(this) as string;
          return real&&this.deviceId?label(this.kind,this.deviceId):real;
        }});
        // Chromium serializes its internal label without calling the JS getter.
        const descriptor=Object.getOwnPropertyDescriptor(proto,'toJSON');
        if(descriptor?.configurable && typeof descriptor.value==='function'){
          const serialize=descriptor.value;
          Object.defineProperty(proto,'toJSON',{...descriptor,value:function(this:MediaDeviceInfo){
            const result=serialize.call(this);
            if(result.label && result.deviceId)result.label=label(result.kind,result.deviceId);
            return result;
          }});
        }
      }catch{}
    }
  }
  if(typeof MediaStreamTrack!=='undefined') {
    const proto=MediaStreamTrack.prototype,native=Object.getOwnPropertyDescriptor(proto,'label');
    if(native?.get&&native.configurable){
      const read=native.get;
      try{Object.defineProperty(proto,'label',{configurable:true,enumerable:native.enumerable,
        get:function(this:MediaStreamTrack):string{
          const real=read.call(this) as string;
          if(!real||(this.kind!=='audio'&&this.kind!=='video'))return real;
          let id:string|undefined;
          try{id=this.getSettings().deviceId;}catch{return real;}
          return id?label(this.kind==='video'?'videoinput':'audioinput',id):real;
        }});
      }catch{}
    }
  }
}
