import {execFileSync} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const root=new URL('../',import.meta.url);
await mkdir(new URL('dist/',root),{recursive:true});
execFileSync(process.env.GOEXE || 'go',['build','-mod=readonly','-trimpath','-o',
  fileURLToPath(new URL('dist/rtc-lab.exe',root)),'.'],{
  cwd:fileURLToPath(new URL('tests/rtc-lab/',root)),stdio:'inherit',windowsHide:true
});
