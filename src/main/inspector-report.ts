import { labels, type Category, type Report } from '../shared/inspector';

// Only the enumerated browser readings may reach the save dialog. Unknown nested keys are rejected too.
type Shape = 'string' | 'number' | 'boolean' | [Shape] | { [key: string]: Shape };
const textList: [Shape] = ['string'];
const brands: [Shape] = [{ brand: 'string', version: 'string' }];
const regional: Record<string, Shape> = { dateLocale: 'string', numberLocale: 'string', dates: [['number']] };
const context: Shape = { ...regional, userAgent: 'string', language: 'string', languages: textList, hardwareConcurrency: 'number',
  deviceMemory: 'number', timeZone: 'string', secureContext: 'boolean' };
const gl: Shape = { vendor: 'string', renderer: 'string', debugRendererInfo: 'boolean', version: 'string', shadingLanguageVersion: 'string',
  unmaskedVendor: 'string', unmaskedRenderer: 'string', maxTextureSize: 'number', maxRenderbufferSize: 'number',
  maxTextureUnits: 'number', maxViewportDims: ['number'], extensions: textList };
const offscreen: Shape = {pixels:'string',png:'string',transfer:'string',webgl2:'boolean'};
const comparison: Shape = { observed: context, differencesFromTop: textList };
const gpuIds: Shape = {vendor:'string', architecture:'string', device:'string', description:'string',
  subgroupMinSize:'number', subgroupMaxSize:'number', developerDiagnostics:'string'};
const fields: Record<Category, Shape> = {
  agent: { userAgent: 'string', platform: 'string', vendor: 'string', secureContext: 'boolean' },
  hints: { brands, mobile: 'boolean', platform: 'string', architecture: 'string', bitness: 'string',
    fullVersionList: brands, model: 'string', platformVersion: 'string', wow64: 'boolean' },
  region: { ...regional, language: 'string', languages: textList, locale: 'string', calendar: 'string', numberingSystem: 'string',
    timeZone: 'string', utcOffsetMinutes: 'number' },
  screen: { width: 'number', height: 'number', availWidth: 'number', availHeight: 'number', colorDepth: 'number',
    pixelDepth: 'number', orientation: 'string', devicePixelRatio: 'number', outerWidth:'number', outerHeight:'number',
    innerWidth:'number', innerHeight:'number', visualWidth:'number', visualHeight:'number', visualScale:'number',
    cssWidth:'boolean', cssHeight:'boolean', cssWidthRounded:'boolean', cssHeightRounded:'boolean',
    cssDeviceWidth:'boolean', cssDeviceHeight:'boolean', cssResolution:'boolean',
    secDpr:'number',legacyDpr:'number',secWidth:'number',legacyWidth:'number',secHeight:'number' },
  hardware: { hardwareConcurrency: 'number', deviceMemory: 'number' },
  canvas: { offscreen, width: 'number', height: 'number', format: 'string', sha256: 'string' }, webgl: { webgl: gl, webgl2: gl },
  webgpu: { api: 'boolean', adapterInfoAvailable:'boolean', ...gpuIds, deviceInfo:gpuIds,
    features: textList, maxTextureDimension2D: 'number', maxBindGroups: 'number' },
  audio: { audioContext: 'boolean', frames: 'number', sampleRate: 'number', channels: 'number', format: 'string',
    rms: 'number', sha256: 'string' },
  rtc: { peerConnection: 'boolean', getUserMedia: 'boolean', enumerateDevices: 'boolean', camera: 'string',
    microphone: 'string', signalingState: 'string', iceGatheringState: 'string', iceServers: 'number' },
  worker: { ...comparison, offscreen }, iframe: comparison
};
function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function matches(value: unknown, shape: Shape): boolean {
  if (value === null) return true;
  if (shape === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (typeof shape === 'string') return typeof value === shape && (typeof value !== 'string' || value.length <= 1024);
  if (Array.isArray(shape)) return Array.isArray(value) && value.length <= 256 && value.every(v => matches(v, shape[0]));
  return object(value) && Object.entries(value).every(([key, v]) => Object.hasOwn(shape, key) && matches(v, shape[key]));
}

export function encodeReport(report: Report) {
  const invalid = () => new Error('Relatório inválido.');
  if (!object(report) || Object.keys(report).length !== 3 || report.version !== 1 ||
      typeof report.measuredAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(report.measuredAt) ||
      !object(report.categories) || Object.keys(report.categories).length !== Object.keys(labels).length) throw invalid();
  for (const key of Object.keys(labels) as Category[]) {
    const entry = report.categories[key];
    if (!object(entry) || !Object.keys(entry).every(k => ['status','values','note'].includes(k)) ||
        !['ok','partial','unavailable','error'].includes(entry.status) || !object(entry.values) ||
        !matches(entry.values, fields[key]) || (entry.note !== undefined &&
          (typeof entry.note !== 'string' || entry.note.length > 160))) throw invalid();
  }
  return JSON.stringify(report, null, 2) + '\n';
}
