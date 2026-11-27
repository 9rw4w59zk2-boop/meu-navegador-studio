import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,readdir,realpath,rename,lstat,rm,link} from 'node:fs/promises';
import {createReadStream,createWriteStream} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {Transform} from 'node:stream';
import {dirname,join,resolve,relative,isAbsolute,sep} from 'node:path';
import {open as openZip,type ZipFile,type Entry} from 'yauzl';

export interface Release {executable?:string;id:string;file:string;bytes:number;name:string;sha:string;files:Readonly<Record<string,string>>}
const fixture:Release={id:'installation-fixture',file:'installation-fixture.zip',bytes:195,name:'Amostra de instalação · sem navegador',sha:'e380a636cdb8fa16244c734a23f81a77ff4b110a82d2a58ccf19de96532062a5',files:{'docs/README.txt':'a3f13743d06a5e862eb76740b416e775c81a4472dad6531156856df6931edc05'}};
async function fileDigest(file:string){
  const hash=createHash('sha256');
  for await(const bytes of createReadStream(file))hash.update(bytes);
  return hash.digest('hex');
}
function safePath(root:string,name:string){
  if(name.split('/').some(part=>!part||part==='.'||part==='..'||/[<>:"\\|?*\x00-\x1f]/.test(part)||/[ .]$/.test(part)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)))throw Error('Caminho inválido no pacote.');
  const path=resolve(root,name),rel=relative(root,path);
  if(!rel||isAbsolute(rel)||rel.startsWith('..'))throw Error('Caminho externo no pacote.');
  return path;
}
async function verifiedCopy(source:string,copy:string,release:Release){
  const meta=await lstat(source);
  if(!meta.isFile()||meta.size!==release.bytes||meta.size>4*1024**3)throw Error('Pacote ausente do catálogo autorizado.');
  let bytes=0;
  const hash=createHash('sha256');
  const check=new Transform({transform(chunk,_,next){
    bytes+=chunk.length;
    if(bytes>release.bytes)return next(Error('Tamanho do pacote alterado.'));
    hash.update(chunk);next(null,chunk);
  }});
  await pipeline(createReadStream(source),check,createWriteStream(copy,{flags:'wx',mode:0o600}));
  if(bytes!==release.bytes||hash.digest('hex')!==release.sha)throw Error('SHA-256 do pacote diverge do catálogo.');
}
async function extract(copy:string,target:string,release:Release){
  const zip=await new Promise<ZipFile>((ok,fail)=>openZip(copy,{lazyEntries:true,autoClose:false,strictFileNames:true},(error,file)=>error?fail(error):ok(file!)));
  let outputBytes=0;
  const seen=new Set<string>();
  try{
    await new Promise<void>((ok,fail)=>{
      zip.once('error',fail);
      zip.once('end',()=>seen.size===Object.keys(release.files).length?ok():fail(Error('Pacote incompleto.')));
      zip.on('entry',(entry:Entry)=>{void (async()=>{
        const name=entry.fileName,path=safePath(target,name),type=(entry.externalFileAttributes>>>16)&0o170000;
        outputBytes+=entry.uncompressedSize;
        if(outputBytes>16*1024**3||!Object.hasOwn(release.files,name)||seen.has(name.toLowerCase())||(type!==0&&type!==0o100000)||entry.isEncrypted()||entry.uncompressedSize>4*1024**3)throw Error('Entrada não autorizada no pacote.');
        seen.add(name.toLowerCase());await mkdir(dirname(path),{recursive:true});
        const stream=await new Promise<NodeJS.ReadableStream>((yes,no)=>zip.openReadStream(entry,(err,s)=>err?no(err):yes(s!)));
        const hash=createHash('sha256');let bytes=0;
        const check=new Transform({transform(chunk,_,next){bytes+=chunk.length;if(bytes>entry.uncompressedSize)return next(Error('Tamanho inesperado.'));hash.update(chunk);next(null,chunk);}});
        await pipeline(stream,check,createWriteStream(path,{flags:'wx',mode:0o600}));
        if(bytes!==entry.uncompressedSize||hash.digest('hex')!==release.files[name])throw Error('Conteúdo incorreto no pacote.');
        zip.readEntry();
      })().catch(fail);});
      zip.readEntry();
    });
  }finally{zip.close();}
}

export class ManagedPackages{
  private busy=false;
  constructor(private readonly root:string,private readonly assets:string,private readonly release:Release=fixture){}
  private async rootPath(){
    await mkdir(this.root,{recursive:true});
    if((await lstat(this.root)).isSymbolicLink())throw Error('Diretório de motores redirecionado.');
    return realpath(this.root);
  }
  async status(reportIncomplete=false){
    const root=await this.rootPath(),target=join(root,this.release.id);
    const directory=await lstat(target).catch(error=>{
      if(error.code==='ENOENT')return null;
      throw error;
    });
    if(!directory)return {name:this.release.name,installed:false};
    if(!directory.isDirectory()||directory.isSymbolicLink())throw Error('Instalação inesperada.');
    // The inventory polls this path. Full content verification is done at installation.
    const entry=safePath(target,this.release.executable??Object.keys(this.release.files)[0]);
    try {
      if(!(await lstat(entry)).isFile()||await realpath(entry)!==entry)throw Error('Entrada da instalação inesperada.');
    } catch(error) {
      if((error as NodeJS.ErrnoException).code==='ENOENT'){
        if(reportIncomplete)return {name:this.release.name,installed:false,incomplete:true};
        throw Error('Instalação incompleta. Os arquivos existentes foram preservados.');
      }
      throw error;
    }
    return {name:this.release.name,installed:true};
  }
  async change(action:unknown,source?:string){
    if(this.busy)throw Error('Aguarde a operação de pacote.');
    if(action!=='install'&&action!=='remove'&&action!=='repair')throw Error('Operação de pacote inválida.');
    this.busy=true;
    try{
      const root=await this.rootPath(),target=join(root,this.release.id);
      const state=await this.status(action==='repair');
      const installed=state.installed;
      if(action==='install'&&!installed || action==='repair'){
        const stage=await mkdtemp(join(root,'.install-'));
        try{
          const archive=join(stage,'package.zip'),contents=join(stage,'contents');
          await verifiedCopy(source??join(this.assets,this.release.file),archive,this.release);
          if(process.platform==='win32' && this.release.executable){
            // Create the empty program directory with the sandbox's read/execute
            // rights before extracting any files. Profile and parent ACLs stay private.
            await promisify(execFile)(join(process.env.SystemRoot!,'System32','WindowsPowerShell','v1.0','powershell.exe'),
              ['-NoProfile','-NonInteractive','-ExecutionPolicy','RemoteSigned','-File',
               join(__dirname,'../scripts/criar-pasta-motor.ps1'),contents],{windowsHide:true,timeout:15000});
          }else await mkdir(contents);
          await extract(archive,contents,this.release);
          if(action==='repair' && (installed || state.incomplete)){
            // Never replace an existing file. A failed repair is safely retried.
            const missing:string[]=[];
            for(const [name,expected] of Object.entries(this.release.files)){
              const path=safePath(target,name);
              let parent=dirname(path);
              while(parent!==target){
                const info=await lstat(parent).catch(err=>{if(err.code!=='ENOENT')throw err;return null;});
                if(info && (!info.isDirectory()||info.isSymbolicLink()))throw Error('Pasta da instalação redirecionada.');
                parent=dirname(parent);
              }
              const info=await lstat(path).catch(err=>{if(err.code!=='ENOENT')throw err;return null;});
              if(!info)missing.push(name);
              else if(!info.isFile()||info.isSymbolicLink()||await fileDigest(path)!==expected)
                throw Error('Arquivo existente diverge do catálogo. Reparação interrompida.');
            }
            // Make a previously missing executable available after its dependencies.
            for(const name of [...missing.filter(n=>n!==this.release.executable),...missing.filter(n=>n===this.release.executable)]){
              const path=safePath(target,name);
              await mkdir(dirname(path),{recursive:true});
              if(await realpath(dirname(path))!==dirname(path))throw Error('Pasta da instalação redirecionada.');
              await link(safePath(contents,name),path);
            }
          }else await rename(contents,target);
        }
        finally{if(dirname(stage)===root)await rm(stage,{recursive:true,force:true});}
      }
      if(action==='remove'&&installed){
        // Remove only an intact, known package. Preserve user files or redirected entries.
        const inspect=async(folder:string):Promise<string[]>=>{
          const files:string[]=[];
          for(const entry of await readdir(folder,{withFileTypes:true})){
            const path=join(folder,entry.name),key=relative(target,path).split(sep).join('/');
            if(entry.isSymbolicLink()||!Object.keys(this.release.files).some(n=>n===key||n.startsWith(key+'/')))throw Error('Arquivos inesperados. Pacote preservado.');
            if(entry.isDirectory())files.push(...await inspect(path));
            else if(entry.isFile()&&await fileDigest(path)===this.release.files[key])files.push(key);
            else throw Error('Arquivo alterado. Pacote preservado.');
          }
          return files;
        };
        if((await inspect(target)).length!==Object.keys(this.release.files).length)throw Error('Instalação incompleta. Pacote preservado.');
        if(dirname(target)!==root||await realpath(target)!==target)throw Error('Destino inesperado.');
        await rm(target,{recursive:true});
      }
      return await this.status();
    }finally{this.busy=false;}
  }
}
