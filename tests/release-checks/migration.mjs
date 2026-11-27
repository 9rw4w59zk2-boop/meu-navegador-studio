// Executar em duas etapas, exclusivamente em uma instalação e um catálogo descartáveis.
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import assert from 'node:assert/strict';
import {_electron} from 'playwright-core';

const [phase, directory] = process.argv.slice(2);
assert.ok(['seed','verify'].includes(phase));
const root = resolve(directory);
assert.equal(await readFile(join(root,'.qa-owner'),'utf8'),root);
const user = join(root,'local','Meu Navegador Studio');
const exe = join(root,'app','Studio Engine QA 032.exe');
const app = await _electron.launch({executablePath:exe,env:{...process.env,LOCALAPPDATA:join(root,'local')},timeout:120000});
try {
  const page = await app.firstWindow({timeout:120000});
  assert.equal(await app.evaluate(({app})=>app.getPath('userData')),user);
  const version = await app.evaluate(({app})=>app.getVersion());
  const gallery = join(user,'studio-gallery');
  const name='studio-abcd1234.png';
  const fixture=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6xkAAAAASUVORK5CYII=','base64');
  if(phase==='seed') {
    assert.equal(version,'0.3.2');
    const id=await page.evaluate(()=>window.desktop.profiles.create({name:'Migração QA 032',group:'Teste',home:'',engine:'electron'}));
    await writeFile(join(root,'qa-id'),id,{flag:'wx'});
    await mkdir(gallery,{recursive:true});
    await writeFile(join(gallery,name),fixture,{flag:'wx'});
  } else {
    assert.equal(version,'0.4.0');
    const id=await readFile(join(root,'qa-id'),'utf8');
    assert.ok((await page.evaluate(()=>window.desktop.profiles.list())).some(p=>p.id===id&&p.name==='Migração QA 032'));
    assert.equal((await page.evaluate(()=>window.desktop.advancedProfiles.list())).length,0);
    assert.ok((await page.evaluate(()=>window.desktop.advanced.call('galeria',[]))).some(p=>p.somenteLeitura===true));
    assert.deepEqual(await readFile(join(gallery,name)),fixture);
    await page.getByRole('group',{name:'Modo de trabalho'}).getByRole('button',{name:'Avançado',exact:true}).click();
    const nav=page.locator('.sidebar');
    const content=page.locator('.advanced-page');
    await content.getByRole('button',{name:'Criar em massa',exact:true}).click();
    const modal=page.getByRole('dialog',{name:'Criar perfis em massa'});
    await modal.getByLabel('Quantidade de perfis',{exact:true}).fill('2');
    await modal.getByRole('button',{name:'Cancelar',exact:true}).click();
    for(const section of ['Janelas','Computadores','Configurações','Atualizações']) {
      const item=page.getByRole('button',{name:section,exact:true,includeHidden:true});
      const group=nav.locator('details').filter({has:item});
      if(await group.count() && (await group.getAttribute('open'))===null) await group.locator('summary').click();
      await nav.getByRole('button',{name:section,exact:true}).click();
      if(section==='Configurações') {
        await content.getByRole('button',{name:'ComfyUI',exact:true}).click();
        await content.getByRole('heading',{name:'Conexão com o ComfyUI'}).waitFor();
      }
    }
  }
  console.log(phase,version,'OK');
} finally {await app.close();}
