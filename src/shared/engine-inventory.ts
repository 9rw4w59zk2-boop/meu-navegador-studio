/** Read-only version diagnostics. No launches, identity changes, installs or network requests. */
export type InventoryEngine = 'electron' | 'privacy160';
export type InventoryState = 'available' | 'unavailable' | 'pin-mismatch' | 'storage-newer' | 'storage-other-engine' | 'invalid';
export interface VersionProfile {
  name: string;
  group: string;
  engine: InventoryEngine;
  pin: string | null;
  recordedEngine: string | null;
  recordedVersion: string | null;
  invalid: boolean;
}
export interface InventoryRow extends VersionProfile {
  installed: string | null;
  state: InventoryState;
}
export interface EngineInventory {
  components?: {name:string;present:boolean;version:string|null;recognized:boolean}[];
  checkedAt: string;
  motors: {engine: InventoryEngine; installed: string | null; profileCount: number; attention: number}[];
  profiles: InventoryRow[];
}
const validVersion = (v: unknown): v is string => typeof v === 'string' && /^\d{1,7}(?:\.\d{1,7}){3}$/.test(v);
export function compareVersions(a: string, b: string): number {
  if (!validVersion(a) || !validVersion(b)) throw Error('Versão inválida.');
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}
export function buildEngineInventory(installed: Record<InventoryEngine, string | null>, profiles: readonly VersionProfile[], checkedAt: string): EngineInventory {
  const versions = {electron: validVersion(installed.electron) ? installed.electron : null,
    privacy160: validVersion(installed.privacy160) ? installed.privacy160 : null};
  const rows = profiles.map((profile): InventoryRow => {
    const current = versions[profile.engine];
    let state: InventoryState = 'available';
    if (profile.invalid || (profile.pin !== null && !validVersion(profile.pin)) ||
      (profile.recordedVersion !== null && !validVersion(profile.recordedVersion)) ||
      (profile.recordedEngine === null) !== (profile.recordedVersion === null)) state = 'invalid';
    else if (profile.recordedEngine !== null && profile.recordedEngine !== profile.engine) state = 'storage-other-engine';
    else if (!current) state = 'unavailable';
    else if (profile.recordedVersion !== null && compareVersions(profile.recordedVersion, current) > 0) state = 'storage-newer';
    else if (profile.pin !== null && profile.pin !== current) state = 'pin-mismatch';
    return {...profile, installed:current, state};
  });
  const motors = (['electron','privacy160'] as const).map(engine => ({engine, installed: versions[engine],
    profileCount:rows.filter(row=>row.engine===engine).length,
    attention:rows.filter(row=>row.engine===engine && row.state!=='available').length}));
  return {checkedAt,motors,profiles:rows};
}
