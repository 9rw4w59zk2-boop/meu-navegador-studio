import type { IdentitySettings } from './identity';

// UTC noon, January and July 2024, plus January 2018 (Brazil still observed DST).
export const sampleInstants = [1705320000000, 1721044800000, 1516017600000];

export function observeRegion(instants: number[]) {
  return { language: navigator.language, languages: [...navigator.languages],
    dateLocale: Intl.DateTimeFormat().resolvedOptions().locale,
    numberLocale: Intl.NumberFormat().resolvedOptions().locale,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    dates: instants.map(ms => {
      const d = new Date(ms);
      return [d.getTime(), d.getFullYear(), d.getMonth()+1, d.getDate(), d.getHours(), d.getMinutes(), d.getTimezoneOffset()];
    }) };
}

export type Region = ReturnType<typeof observeRegion>;

export function validateRegionalLocale(settings: IdentitySettings) {
  if (settings.mode !== 'manual' || !settings.languages.length) return;
  const primary = settings.languages[0];
  if (!Intl.DateTimeFormat.supportedLocalesOf(primary).length || !Intl.NumberFormat.supportedLocalesOf(primary).length)
    throw new Error('Identidade regional: idioma primário sem suporte de formatação.');
}

export function expectedDates(zone: string) {
  const fmt = new Intl.DateTimeFormat('en-US', {timeZone:zone, year:'numeric', month:'numeric',
    day:'numeric', hour:'numeric', minute:'numeric', hourCycle:'h23'});
  return sampleInstants.map(ms => {
    const parts = Object.fromEntries(fmt.formatToParts(ms).map(p => [p.type, Number(p.value)]));
    const {year, month, day, hour, minute} = parts;
    return [ms,year,month,day,hour,minute,(ms-Date.UTC(year,month-1,day,hour,minute))/60000];
  });
}

// Chromium expands base languages in the HTTP header for its native preference list.
export function headerMatches(header: string | null, languages: string[]) {
  if (!header) return false;
  const expanded: string[] = [];
  languages.forEach((lang,i) => {
    if (!expanded.includes(lang)) expanded.push(lang);
    const base = lang.split('-')[0];
    if (languages[i+1]?.split('-')[0] !== base && !expanded.includes(base)) expanded.push(base);
  });
  const normalized = header.toLowerCase().replaceAll(' ', '');
  const weighted = expanded.map((tag,i)=>i ? tag + ';q=0.' + Math.max(1,10-i) : tag).join(',');
  return normalized === weighted.toLowerCase() || (languages.length === 1 && normalized === languages[0].toLowerCase());
}

export function verifyRegion(request: IdentitySettings, region: Region, header: string | null) {
  if (request.mode === 'automatic') return;
  const languages = request.languages;
  if (languages.length && (!headerMatches(header,languages) || region.language !== languages[0] ||
      JSON.stringify(region.languages) !== JSON.stringify(languages)))
    throw new Error('Identidade regional: o motor não confirmou os idiomas solicitados.');
  if (languages.length && (region.dateLocale !== languages[0] || region.numberLocale !== languages[0]))
    throw new Error('Identidade regional: o motor não oferece o locale de formatação solicitado nesta configuração.');
  if (request.referenceTimeZone && (region.timeZone !== request.referenceTimeZone ||
      JSON.stringify(region.dates) !== JSON.stringify(expectedDates(request.referenceTimeZone))))
    throw new Error('Identidade regional: o motor não confirmou o fuso e os deslocamentos solicitados.');
}
