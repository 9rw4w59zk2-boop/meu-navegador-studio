import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createRequire} from 'node:module';
import {mkdtemp,mkdir,writeFile,readFile,lstat,realpath,rm,cp,rename,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {_electron as electron} from 'playwright-core';

/** Every native check owns a new catalog; it never opens the user's habitual database. */
export async function isolatedStudio(executablePath,run){
  assert.equal(process.platform,'win32','Este ensaio exige Windows.');
  const parent=resolve(process.env.STUDIO_QA_ROOT||tmpdir());
  await mkdir(parent,{recursive:true});
  const root=await mkdtemp(join(await realpath(parent),'studio-040-qa-'));
  const marker=randomUUID(),markerPath=join(root,'.studio-qa-owner');
  await writeFile(markerPath,marker,{flag:'wx'});
  const fromSource=executablePath==='--source';
  const isolatedData=join(root,'Meu Navegador Studio');
  let prepared=false;
  let application;
  const open=async()=>{
    if(fromSource&&!prepared){
      const engineRoot=process.env.STUDIO_QA_ENGINES || join(process.env.LOCALAPPDATA,'Meu Navegador Studio','managed-engines');
      const ids=JSON.parse(await readFile('resources/engine-packages/bundled.json','utf8'));
      const managed=join(isolatedData,'managed-engines');
      await mkdir(managed,{recursive:true});
      for(const id of ids){
        const stage=await mkdtemp(join(root,'.install-')),contents=join(stage,'contents');
        // Apply the same package-only AppContainer read permissions as the real installer.
        await promisify(execFile)(join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
          ['-NoProfile','-NonInteractive','-ExecutionPolicy','RemoteSigned','-File',resolve('scripts/criar-pasta-motor.ps1'),contents],{windowsHide:true});
        for(const item of await readdir(join(engineRoot,id)))await cp(join(engineRoot,id,item),join(contents,item),{recursive:true,errorOnExist:true,force:false});
        await rename(contents,join(managed,id));
      }
      prepared=true;
    }
    assert.ok(!application,'A instância anterior ainda está em execução.');
    application=await electron.launch({executablePath:fromSource?createRequire(import.meta.url)('electron'):resolve(executablePath),args:fromSource?[resolve('.'),'--user-data-dir='+isolatedData]:[],timeout:240_000,env:{...process.env,LOCALAPPDATA:root}});
    const page=await application.firstWindow({timeout:240_000});
    page.setDefaultTimeout(30_000);
    await page.getByRole('navigation',{name:'Navegação principal'}).waitFor();
    const actual=await application.evaluate(({app})=>app.getPath('userData'));
    assert.equal(resolve(actual).toLowerCase(),join(root,'Meu Navegador Studio').toLowerCase(),'O aplicativo abriu um catálogo fora do ensaio.');
    return{application,page,catalog:actual};
  };
  const close=async()=>{if(application){const current=application;await current.close();application=undefined;}};
  try{return await run({open,close,root});}
  finally{
    try{await close();}catch(error){console.warn(`A instância de QA não confirmou encerramento. Pasta preservada: ${root}`);throw error;}
    // Only delete the exact new directory while ownership and canonical path still match.
    try{
      const entry=await lstat(root);
      assert.ok(entry.isDirectory()&&!entry.isSymbolicLink());
      assert.equal((await realpath(root)).toLowerCase(),resolve(root).toLowerCase());
      assert.equal(await readFile(markerPath,'utf8'),marker);
      if(process.env.STUDIO_QA_KEEP==='1')console.log('Catálogo sintético preservado em '+root);
      else await rm(root,{recursive:true,maxRetries:2,retryDelay:300});
    }catch(error){console.warn(`QA encerrado; limpeza não concluída em ${root}: ${error.message}`);}
  }
}

export async function forwardSyntheticPage(binary,folder,url){
  // Forward to the running singleton using its actual directory spelling (long or 8.3).
  const inspect = `$ErrorActionPreference='Stop'
    $fs=New-Object -ComObject Scripting.FileSystemObject
    $target=$fs.GetFolder($env:QA_PROFILE_DIRECTORY).ShortPath
    Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | ForEach-Object {
      if($_.ExecutablePath -eq $env:QA_ENGINE_FILE -and $_.CommandLine -notmatch '(?:^|\\s)--type=' -and
         $_.CommandLine -match '(?:"--user-data-dir=([^"]+)"|--user-data-dir="([^"]+)"|--user-data-dir=([^\\s"]+))') {
        $dir=@($Matches[1],$Matches[2],$Matches[3]) -ne $null | Select-Object -First 1
        if ($fs.GetFolder($dir).ShortPath -eq $target) { $dir }
      }
    }`;
  const {stdout}=await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-Command',inspect],
    {windowsHide:true,env:{...process.env,QA_ENGINE_FILE:await realpath(binary),QA_PROFILE_DIRECTORY:folder}});
  const runningFolder=stdout.trim();
  assert.equal(await realpath(runningFolder),await realpath(folder));
  await promisify(execFile)(binary,['--user-data-dir='+runningFolder,url],{windowsHide:true,timeout:15000});
}
