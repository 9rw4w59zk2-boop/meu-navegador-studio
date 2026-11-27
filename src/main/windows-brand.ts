import {app} from 'electron';
import {join} from 'node:path';
import brand from '../../resources/branding/windows.json';

export const windowIcon = join(__dirname,'Meu-Navegador.ico');
export function registerWindowsBrand(){
  if(process.platform!=='win32')return;
  app.setAppUserModelId(brand.appId);
  app.on('browser-window-created',(_,window)=>{
    const command='"'+process.execPath+'"'+(app.isPackaged?'':' "'+app.getAppPath()+'"');
    window.setAppDetails({appId:brand.appId,appIconPath:windowIcon,appIconIndex:0,
      relaunchCommand:command,relaunchDisplayName:brand.name});
  });
}
