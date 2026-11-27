import { labels, type Category } from './inspector';

// Compatibility summaries, not reusable browser identities. Never retain raw readings.
export const referenceCategories = Object.keys(labels) as Category[];
export const referenceStatuses = ['ok', 'partial', 'unavailable', 'error'] as const;
export type ReferenceStatus = typeof referenceStatuses[number];
export const catalogLimit = 100;
export const catalogFileLimit = 2 * 1024 * 1024;
export const catalogStorageKey = 'meu-navegador.compatibility-references.v1';
export type ReferenceEntry = {
  day: string;
  engine: 'privacy160' | 'unknown';
  version: string | null;
  source: 'inspector-json' | 'inspector-normal';
  categories: Record<Category, ReferenceStatus>;
};

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function day(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw Error('Data inválida.');
  const parsed = new Date(value + 'T00:00:00.000Z');
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw Error('Data inválida.');
  return value;
}
function status(value: unknown): ReferenceStatus {
  if (typeof value !== 'string' || !(referenceStatuses as readonly string[]).includes(value)) throw Error('Estado de medição inválido.');
  return value as ReferenceStatus;
}
function version(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || !/^\d{1,6}(?:\.\d{1,6}){3}$/.test(value)) throw Error('Versão do motor inválida.');
  return value;
}
function categories(value: unknown, extract: (x: unknown) => ReferenceStatus): Record<Category, ReferenceStatus> {
  if (!object(value) || referenceCategories.some(k => !Object.hasOwn(value, k))) throw Error('Relatório sem todas as categorias do Inspector.');
  return Object.fromEntries(referenceCategories.map(k => [k, extract(value[k])])) as Record<Category, ReferenceStatus>;
}

/** Import deliberately retains only categorical outcomes, never measurements or identifiers. */
export function summarizeInspector(raw: unknown): ReferenceEntry {
  if (!object(raw) || raw.version !== 1 || typeof raw.measuredAt !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(raw.measuredAt) || !Number.isFinite(Date.parse(raw.measuredAt))) {
    throw Error('Selecione um relatório JSON v1 exportado pelo Inspector.');
  }
  const metadata = object(raw.measurement) ? raw.measurement : undefined;
  const engine = metadata?.engine === 'privacy160' ? 'privacy160' : 'unknown';
  return {
    day: day(raw.measuredAt.slice(0, 10)), engine,
    version: engine === 'privacy160' ? version(metadata?.version) : null,
    source: 'inspector-json',
    categories: categories(raw.categories, x => {
      if (!object(x) || !object(x.values)) throw Error('Categoria do Inspector inválida.');
      return status(x.status);
    })
  };
}

function readEntry(raw: unknown): ReferenceEntry {
  if (!object(raw) || (raw.source !== 'inspector-json' && raw.source !== 'inspector-normal') || (raw.engine !== 'privacy160' && raw.engine !== 'unknown')) throw Error('Registro incompatível.');
  const states = categories(raw.categories, status);
  if (raw.source === 'inspector-normal' && (raw.engine !== 'privacy160' || referenceCategories.some(key =>
    key === 'hardware' ? !['ok','partial','unavailable'].includes(states[key]) :
    key === 'screen' || key === 'region' ? !['partial','unavailable'].includes(states[key]) : states[key] !== 'unavailable'))) {
    throw Error('Resumo de abertura normal contém estados fora da cobertura medida.');
  }
  return { day: day(raw.day), engine: raw.engine, version: raw.engine === 'privacy160' ? version(raw.version) : null,
    source: raw.source, categories: states };
}
export function decodeCatalog(raw: unknown): ReferenceEntry[] {
  if (!object(raw) || raw.schema !== 'meu-navegador.compatibility-catalog' || raw.version !== 1 || !Array.isArray(raw.entries) || raw.entries.length > catalogLimit) {
    throw Error('Catálogo inválido ou acima do limite de 100 registros.');
  }
  const unique = new Map<string, ReferenceEntry>();
  for (const entry of raw.entries.map(readEntry)) unique.set(referenceKey(entry), entry);
  return [...unique.values()];
}
export function encodeCatalog(entries: readonly ReferenceEntry[]): string {
  if (entries.length > catalogLimit) throw Error('Limite de registros atingido.');
  return JSON.stringify({schema: 'meu-navegador.compatibility-catalog', version: 1, entries: entries.map(readEntry)}, null, 2);
}
export function addReference(entries: readonly ReferenceEntry[], next: ReferenceEntry): ReferenceEntry[] {
  const normalized = readEntry(next);
  const key = JSON.stringify(normalized);
  const existing = entries.map(readEntry);
  if (existing.some(item => JSON.stringify(item) === key)) return existing;
  if (existing.length >= catalogLimit) throw Error('Catálogo cheio. Exporte e remova registros antes de importar outros.');
  return [normalized, ...existing];
}
export function counts(entry: ReferenceEntry): Record<ReferenceStatus, number> {
  const result = {ok: 0, partial: 0, unavailable: 0, error: 0};
  for (const value of Object.values(entry.categories)) result[value]++;
  return result;
}

/** Stable key for a sanitized summary; contains no raw measurement or profile ID. */
export function referenceKey(entry: ReferenceEntry): string {
  return JSON.stringify(readEntry(entry));
}
export function engineKey(entry: ReferenceEntry): string {
  return `${entry.engine}:${entry.version ?? 'unknown'}`;
}
export type ReferenceFilters = {category?: Category | 'all'; from?: string; to?: string; source?: ReferenceEntry['source'] | 'all'};
export function filterReferences(entries: readonly ReferenceEntry[], engine: string, outcome: ReferenceStatus | 'all', filters: ReferenceFilters = {}): ReferenceEntry[] {
  const category = filters.category && filters.category !== 'all' ? filters.category : undefined;
  return entries.filter(entry => (engine === 'all' || engineKey(entry) === engine) &&
    (!filters.source || filters.source === 'all' || entry.source === filters.source) &&
    (!filters.from || entry.day >= filters.from) && (!filters.to || entry.day <= filters.to) &&
    (outcome === 'all' || (category ? entry.categories[category] === outcome : Object.values(entry.categories).includes(outcome))));
}
export function parseReferenceImport(text: string): ReferenceEntry[] {
  if (new TextEncoder().encode(text).length > catalogFileLimit) throw Error('Arquivo ou texto acima de 2 MB.');
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw Error('JSON inválido.'); }
  const entries = object(raw) && raw.schema === 'meu-navegador.compatibility-catalog' ? decodeCatalog(raw) : [summarizeInspector(raw)];
  if (!entries.length) throw Error('O conteúdo não contém registros.');
  return entries;
}
export function compareReferences(before: ReferenceEntry, after: ReferenceEntry) {
  const a = readEntry(before), b = readEntry(after);
  return {
    sameEngineVersion: a.engine !== 'unknown' && a.version !== null && engineKey(a) === engineKey(b),
    rows: referenceCategories.map(category => ({ category, before: a.categories[category], after: b.categories[category], changed: a.categories[category] !== b.categories[category] }))
  };
}
export function categoryCoverage(entries: readonly ReferenceEntry[]) {
  return referenceCategories.map(category => {
    const totals: Record<ReferenceStatus, number> = { ok: 0, partial: 0, unavailable: 0, error: 0 };
    for (const entry of entries) totals[entry.categories[category]]++;
    return { category, ...totals };
  });
}

/** A single report can be transferred as an already sanitized catalog document. */
export function inspectorSummaryJson(report: unknown, engineVersion?: string): string {
  if (!object(report)) throw Error('Relatório inválido.');
  const entry = summarizeInspector({version: report.version, measuredAt: report.measuredAt, categories: report.categories,
    ...(engineVersion ? {measurement: {engine:'privacy160', version:engineVersion}} : {})});
  return encodeCatalog([entry]);
}
