// Keep a copied configuration independent when the central assigns a new UUID.
export function profilePattern(id:string, surface:'canvas'|'audio') {
  let hash=2166136261;
  for(const c of surface+id.toLowerCase()) hash=Math.imul(hash^c.charCodeAt(0),16777619);
  return (hash>>>1)||1;
}

// Independent oracle for the native, bounded rounding policy.
export function threshold(key:number,x:number,y:number,channel:number) {
  let n=key ^ Math.imul(x,0x9e3779b1) ^ Math.imul(y,0x85ebca6b) ^ Math.imul(channel,0xc2b2ae35);
  n=Math.imul(n^(n>>>16),0x7feb352d);
  n=Math.imul(n^(n>>>15),0x846ca68b);
  return (((n^(n>>>16))>>>8)+0.5)/16777216;
}
