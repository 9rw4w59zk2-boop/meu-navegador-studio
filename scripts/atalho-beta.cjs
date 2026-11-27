// Run with the project's Electron and the executable produced by package:win.
const {app,shell}=require('electron');
const {realpathSync,existsSync}=require('node:fs');
const {join,dirname,basename}=require('node:path');
const brand=require('../resources/branding/windows.json');
app.whenReady().then(()=>{
  const exe=realpathSync(process.argv.at(-1));
  const release=realpathSync(join(__dirname,'../release'));
  if(dirname(dirname(exe))!==release || basename(exe)!==brand.executable)throw Error('Executável da beta inválido.');
  const shortcut=join(app.getPath('desktop'),'Meu Navegador Studio.lnk');
  if(existsSync(shortcut)){
    const old=shell.readShortcutLink(shortcut);
    if(old.appUserModelId!==brand.appId || dirname(dirname(old.target))!==release)throw Error('O atalho existente pertence a outra instalação.');
  }
  if(!shell.writeShortcutLink(shortcut,'create',{target:exe,cwd:dirname(exe),icon:exe,iconIndex:0,
    appUserModelId:brand.appId,description:brand.name}))throw Error('Não foi possível gravar o atalho da beta.');
  const saved=shell.readShortcutLink(shortcut);
  if(saved.appUserModelId!==brand.appId || saved.target!==exe || saved.icon!==exe)throw Error('Falha ao conferir o atalho.');
  console.log(shortcut);
  app.quit();
}).catch(err=>{console.error(err.message);app.exit(1);});
