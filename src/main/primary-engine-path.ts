import {app} from 'electron';
import {existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import bundledIds from '../../resources/engine-packages/bundled.json';
import bundled160 from '../../resources/engine-packages/privacy160-releases.json';

export const legacyExecutable = resolve(__dirname, '../runtime/Privacy160/chrome.exe');
export const bundledRelease=bundled160.find(release=>bundledIds.includes(release.id));

function linuxChromeCandidates(){
  return [
    process.env.STUDIO_CHROME,
    process.env.LAB_CHROME,
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
    '/home/ubuntu/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',
  ].filter((path): path is string => !!path);
}

export function primaryExecutable(){
  // Linux/dev: host Chromium until Privacy160 Windows binaries are available.
  if(process.platform!=='win32'){
    for(const candidate of linuxChromeCandidates())if(existsSync(candidate))return candidate;
    throw Error('Versão: instale o Google Chrome/Chromium ou defina STUDIO_CHROME para rodar no Linux.');
  }
  if(!bundledRelease)throw Error('Chromium 160 não consta no catálogo incluído.');
  return join(app.getPath('userData'),'managed-engines',bundledRelease.id,bundledRelease.executable);
}
