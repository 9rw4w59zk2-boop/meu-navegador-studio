import {optionalFontFamilies, type OptionalFontFamily} from '../shared/identity';

type QueryFonts = (options: {postscriptNames: string[]}) => Promise<{postscriptName: string}[]>;

async function withinDeadline<T>(operation:Promise<T>):Promise<T> {
  let timer:ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([operation,new Promise<never>((_,reject)=>{
      timer=setTimeout(()=>reject(new DOMException('Prazo excedido','TimeoutError')),5000);
    })]);
  } finally {clearTimeout(timer);}
}

export async function measureLocalFonts() {
  const hasDocument = typeof document !== 'undefined';
  const surface = hasDocument ? document.createElement('canvas') : new OffscreenCanvas(320,64);
  surface.width = 320;
  surface.height = 64;
  const ctx = surface.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) throw new Error('Canvas 2D indisponível');
  const pen = ctx;
  const fontSet = hasDocument ? document.fonts : (globalThis as unknown as {fonts:FontFaceSet}).fonts;
  const sample = 'Wi pão 0123';
  async function draw(family: string) {
    pen.clearRect(0,0,320,64);
    pen.font = '28px "'+family+'", "Courier New", monospace';
    const width = pen.measureText(sample).width;
    pen.fillText(sample,2,42);
    let bytes;
    try { bytes = pen.getImageData(0,0,320,64).data; }
    catch (error) {
      if (error instanceof DOMException && error.name === 'SecurityError') return {width, sha256:null};
      throw error;
    }
    return crypto.subtle.digest('SHA-256',bytes.buffer as ArrayBuffer).then(buffer=>({
      width, sha256:Array.from(new Uint8Array(buffer),n=>n.toString(16).padStart(2,'0')).join('')
    }));
  }
  // Capture all three installed-family requests before the first suspension.
  const initial = await Promise.all(['Arial','Comic Sans MS','Privacy160 Missing Face'].map(draw));
  const errorName = (e:unknown) => e instanceof Error ? e.name : 'Error';
  async function load(label:string, source:string|ArrayBuffer) {
    if (typeof FontFace === 'undefined' || !fontSet) return {status:'indisponível',reading:null};
    const face = new FontFace(label,source);
    try {
      await withinDeadline(face.load());
      fontSet.add(face);
      return {status:'carregada',reading:await draw(label)};
    } catch(e) {return {status:errorName(e),reading:null};}
    finally {fontSet.delete(face);}
  }
  const [allowed,excluded,alias,missing,web] = await Promise.all([
    load('ProbeArial','local("Arial")'), load('ProbeComic','local("Comic Sans MS")'),
    load('ProbeComicPS','local("ComicSansMS")'), load('ProbeMissing','local("Privacy160 Missing Face")'),
    load('ProbeWeb','url("./Ahem.ttf") format("truetype")')
  ]);
  async function bufferFont() {
    try {
      const response=await fetch('./Ahem.ttf',{credentials:'omit',signal:AbortSignal.timeout(5000)});
      if (!response.ok) throw new Error('Fonte indisponível');
      return await load('ProbeBuffer',await response.arrayBuffer());
    } catch(e) {return {status:errorName(e),reading:null};}
  }
  const optionalFamilies: Record<string,string> = {};
  for (const family of optionalFontFamilies) {
    if(typeof FontFace==='undefined'){optionalFamilies[family]='indisponível';continue;}
    const face=new FontFace('Inspector optional family','local("'+family+'")');
    try {await withinDeadline(face.load());optionalFamilies[family]='carregada';}
    catch (e) {optionalFamilies[family]=errorName(e);}
  }
  const query = (globalThis as unknown as {queryLocalFonts?:QueryFonts}).queryLocalFonts;
  async function enumerate() {
    if (!query) return {status:'API indisponível', names:[]};
    try {
      const permission = await withinDeadline(navigator.permissions.query({name:'local-fonts' as PermissionName}));
      if (permission.state !== 'granted') return {status:permission.state==='denied'?'Permissão negada':'Permissão não concedida',names:[]};
      const entries = await withinDeadline(query!.call(globalThis,{postscriptNames:['ArialMT','ComicSansMS']}));
      return {status:'Consulta autorizada',names:entries.map(e=>e.postscriptName).sort()};
    } catch(e) {
      if (e instanceof DOMException && e.name==='SecurityError') {
        if (/visible/i.test(e.message)) return {status:'Documento fora de vista',names:[]};
        if (/activation/i.test(e.message)) return {status:'Ativação do usuário necessária',names:[]};
        if (/policy/i.test(e.message)) return {status:'Bloqueada pela política da origem',names:[]};
      }
      return {status:errorName(e),names:[]};
    }
  }
  return {surface:hasDocument?'Canvas 2D':'OffscreenCanvas',family:{allowed:initial[0],excluded:initial[1],missing:initial[2]},
    optionalFamilies,local:{allowed,excluded,alias,missing},web,buffer:await bufferFont(),enumeration:await enumerate()};
}
export type FontReadings = Awaited<ReturnType<typeof measureLocalFonts>>;

export function fontOutcome(r:FontReadings, reduced:boolean, extras:readonly OptionalFontFamily[]=[]) {
  if (reduced) {
    for(const family of optionalFontFamilies) {
      const state=r.optionalFamilies[family];
      if(state!=='carregada' && state!=='NetworkError') return 'Famílias adicionais não medidas';
      if((state==='carregada')!==extras.includes(family)) return 'Divergência no acesso à família '+family;
    }
  }
  if (!reduced) return 'Automático medido';
  if (r.local.allowed.status!=='carregada' || r.web.status!=='carregada' || r.buffer.status!=='carregada') return 'Controle positivo indisponível';
  const f=r.family;
  if (r.enumeration.names.includes('ComicSansMS')) return 'Divergência na enumeração';
  if (f.allowed.sha256 === null) return 'Métricas e carregamento medidos. Leitura de pixels recusada.';
  if (f.allowed.sha256===f.missing.sha256) return 'Controle de substituição inconclusivo';
  if (r.local.excluded.status==='NetworkError' && r.local.alias.status==='NetworkError' && r.local.missing.status==='NetworkError'
      && f.excluded.sha256===f.missing.sha256 && f.excluded.width===f.missing.width) return 'Redução observada na renderização e em local()';
  return 'Resultados divergentes ou incompletos';
}
