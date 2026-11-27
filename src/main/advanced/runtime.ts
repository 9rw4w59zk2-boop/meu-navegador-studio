import type {StudioUpdaterService} from '../studio/updater';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { BrowserWindow } from 'electron';
import type { ProfileManager } from '../profile-manager';
import type { ProfileStore } from '../profile-store';

export interface AdvancedServices {
  dataDir: string;
  legacyGalleryDir?:string;
  profiles: ProfileManager;
  store: ProfileStore;
  getWindow: () => BrowserWindow | null;
  updater?:StudioUpdaterService;
}
let current: AdvancedServices | undefined;
export function configureRuntime(value: AdvancedServices) {
  if (current) throw Error('O ambiente Avançado já foi inicializado.');
  const dataDir = resolve(value.dataDir);
  mkdirSync(dataDir, {recursive:true,mode:0o700});
  current = {...value,dataDir};
}
export function runtime():AdvancedServices {
  if (!current) throw Error('O ambiente Avançado ainda não está pronto.');
  return current;
}
export const advancedDataDir = () => runtime().dataDir;
export function parentWindow() {
  const parent = runtime().getWindow();
  if (!parent || parent.isDestroyed()) throw Error('Abra a central para concluir esta operação.');
  return parent;
}
