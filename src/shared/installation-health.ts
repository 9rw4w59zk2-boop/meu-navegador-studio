import type { EngineInventory } from './engine-inventory';
import type { ProfileView } from './profiles';
import type { ReferenceEntry } from './reference-catalog';

/** Only aggregate operational information; no identifiers, endpoints or raw observations. */
export function summarizeInstallation(profiles: readonly ProfileView[], inventory: EngineInventory, references: readonly ReferenceEntry[] | null) {
  const counts = {total: profiles.length, open: 0, closed: 0, starting: 0, closing: 0, error: 0, measured: 0};
  for (const p of profiles) {
    counts[p.state]++;
    if (p.observation) counts.measured++;
  }
  return {
    schema: 'meu-navegador.installation-health', version: 1, checkedAt: inventory.checkedAt,
    profiles: counts,
    motors: inventory.motors.map(({engine, installed, profileCount, attention}) => ({engine, installed, profileCount, attention})),
    catalog: references === null ? {available:false, count:null} : {available:true, count:references.length},
    note: 'Inventário local e histórico de medições; não certifica privacidade, segurança ou compatibilidade de sites.'
  } as const;
}
