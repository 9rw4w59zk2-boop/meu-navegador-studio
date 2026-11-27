import {net,protocol,shell,type CustomScheme} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import type {ItemGaleria,TrabalhoIA} from '../../../shared/advanced/types';
import {advancedDataDir,runtime} from '../runtime';

export const pastaGaleria=()=>path.join(advancedDataDir(),'gallery');
const metadata=()=>path.join(pastaGaleria(),'catalog.json');
type Info=Record<string,{quando:number;prompt?:string;fluxo?:string}>;
const MIME:Record<string,string>={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.mp4':'video/mp4','.webm':'video/webm','.mov':'video/quicktime','.mkv':'video/x-matroska'};
const isVideo=(name:string)=>/\.(mp4|webm|mov|mkv)$/i.test(name);
function readInfo():Info {try{return JSON.parse(fs.readFileSync(metadata(),'utf8'));}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return {};throw Error('O catálogo da galeria precisa ser recuperado. Os arquivos foram preservados.');}}
function saveInfo(info:Info){fs.mkdirSync(pastaGaleria(),{recursive:true,mode:0o700});fs.writeFileSync(metadata()+'.tmp',JSON.stringify(info),{mode:0o600});fs.renameSync(metadata()+'.tmp',metadata());}
function known(name:unknown) {
  if(typeof name!=='string'||!name||name!==path.basename(name)||/[<>:"/\\|?*\x00]/.test(name)||!MIME[path.extname(name).toLowerCase()])throw Error('Arquivo da galeria inválido.');
  if(name.startsWith('legado-studio-')){
    const root=runtime().legacyGalleryDir,base=name.slice('legado-'.length);
    if(!root||!/^studio-[a-f0-9-]+\.(png|jpe?g|webp|gif|mp4|webm|mov)$/i.test(base))throw Error('Mídia anterior inválida.');
    const file=path.join(root,base);if(!fs.lstatSync(file).isFile()||fs.lstatSync(file).isSymbolicLink()||path.dirname(fs.realpathSync(file))!==fs.realpathSync(root))throw Error('Mídia anterior fora da galeria.');
    return file;
  }
  if(!Object.hasOwn(readInfo(),name))throw Error('Arquivo ausente do catálogo da galeria.');
  const target=path.join(pastaGaleria(),name);
  if(fs.lstatSync(target).isSymbolicLink()||path.dirname(fs.realpathSync(target))!==fs.realpathSync(pastaGaleria()))throw Error('Arquivo fora da galeria.');
  return target;
}
export const advancedMediaScheme:CustomScheme={scheme:'studio-media',privileges:{standard:true,secure:true,stream:true,supportFetchAPI:true}};
export function ativarProtocolo(){
  protocol.handle('studio-media',async req=>{
    try{const url=new URL(req.url);if(url.host!=='gallery'||url.search||url.hash||!['GET','HEAD'].includes(req.method))return new Response('Não encontrado',{status:404});
      const name=decodeURIComponent(url.pathname.slice(1)),file=known(name);
      const response=await net.fetch(pathToFileURL(file).href,{method:req.method,headers:req.headers});
      const headers=new Headers(response.headers);headers.set('Content-Type',MIME[path.extname(file).toLowerCase()]);headers.set('X-Content-Type-Options','nosniff');headers.set('Content-Security-Policy',"default-src 'none'");
      return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
    }catch{return new Response('Não encontrado',{status:404});}
  });
}
const item=(name:string,info:Info[string]):ItemGaleria=>({arquivo:name,midia:isVideo(name)?'video':'imagem',url:`studio-media://gallery/${encodeURIComponent(name)}`,quando:info.quando,prompt:info.prompt,fluxo:info.fluxo});
export function salvarNaGaleria(result:{trabalho:TrabalhoIA;arquivos:{nome:string;base64:string}[]}):ItemGaleria[]{
  if(!result?.trabalho||!Array.isArray(result.arquivos)||result.arquivos.length>100)throw Error('Resultado da galeria inválido.');
  const files=result.arquivos.map(a=>{const ext=path.extname(a.nome).toLowerCase();if(!MIME[ext]||typeof a.base64!=='string'||a.base64.length>160*1024*1024)throw Error('Formato ou tamanho de mídia não aceito.');return {name:`${randomUUID()}${ext}`,bytes:Buffer.from(a.base64,'base64')};});
  fs.mkdirSync(pastaGaleria(),{recursive:true,mode:0o700});const info=readInfo(),saved:ItemGaleria[]=[];
  for(const file of files){fs.writeFileSync(path.join(pastaGaleria(),file.name),file.bytes,{flag:'wx',mode:0o600});info[file.name]={quando:Date.now(),prompt:result.trabalho.prompt,fluxo:result.trabalho.fluxoNome};saved.push(item(file.name,info[file.name]));}
  saveInfo(info);return saved;
}
export function listarGaleria():ItemGaleria[]{
 const current=Object.entries(readInfo()).filter(([name])=>fs.existsSync(path.join(pastaGaleria(),name))).map(([name,info])=>item(name,info));
 const root=runtime().legacyGalleryDir;
 if(root&&fs.existsSync(root))for(const entry of fs.readdirSync(root,{withFileTypes:true})){if(!entry.isFile()||!/^studio-[a-f0-9-]+\.(png|jpe?g|webp|gif|mp4|webm|mov)$/i.test(entry.name))continue;try{const name='legado-'+entry.name;const file=known(name);current.push({...item(name,{quando:fs.statSync(file).mtimeMs,fluxo:'Galeria anterior do Studio'}),somenteLeitura:true});}catch{}}
 return current.sort((a,b)=>b.quando-a.quando);
}
export function lerDaGaleria(name:string){const file=known(name);if(fs.statSync(file).size>100*1024*1024)throw Error('Arquivo muito grande para uma entrada de imagem.');return {nome:name,base64:fs.readFileSync(file).toString('base64')};}
export function apagarDaGaleria(name:string){if(name.startsWith('legado-'))throw Error('Este arquivo da galeria anterior está preservado no local original. Use Mostrar na pasta para gerenciá-lo.');const file=known(name),info=readInfo();fs.unlinkSync(file);delete info[name];saveInfo(info);}
export function abrirPastaGaleria(){fs.mkdirSync(pastaGaleria(),{recursive:true});return shell.openPath(pastaGaleria());}
export function mostrarNaPasta(name:string){shell.showItemInFolder(known(name));}
