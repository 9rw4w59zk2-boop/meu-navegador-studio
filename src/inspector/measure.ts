import { labels, type Category, type Fields, type Reading, type Report } from '../shared/inspector';
import { observeRegion, sampleInstants } from '../shared/regional';
import { contextValues, type BrowserNavigator } from './context';
import { observeDisplay } from '../shared/display';

import {observeOffscreen} from './offscreen';
import {optionalGpuDiagnosticState} from '../shared/graphics';

const nav: BrowserNavigator = navigator;
const ok = (values: Fields): Reading => ({ status: 'ok', values });
const missing = (note: string, values: Fields = {}): Reading => ({ status: 'unavailable', values, note });
const partial = (values: Fields, note: string): Reading => ({ status: 'partial', values, note });
function bounded<T>(promise: Promise<T>, ms = 6000): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([promise, new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DOMException('Prazo excedido', 'TimeoutError')), ms);
  })]).finally(() => clearTimeout(timer));
}
function errorName(e: unknown) {
  return e instanceof Error && /^[A-Za-z]+Error$/.test(e.name) ? e.name : 'Error';
}
async function hash(bytes: ArrayBuffer) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, n => n.toString(16).padStart(2, '0')).join('');
}

async function hints(): Promise<Reading> {
  const ua = nav.userAgentData;
  if (!ua) return missing('navigator.userAgentData indisponível nesta origem.');
  const values: Fields = { brands: ua.brands.map(b => ({ brand: b.brand, version: b.version })),
    mobile: ua.mobile, platform: ua.platform };
  const keys = ['architecture','bitness','fullVersionList','model','platformVersion','wow64'];
  try {
    const high = await ua.getHighEntropyValues(keys);
    for (const key of keys) {
      const v = high[key];
      if (typeof v === 'string' || typeof v === 'boolean') values[key] = v;
      if (key === 'fullVersionList' && Array.isArray(v))
        values[key] = v.map(({ brand, version }) => ({ brand: String(brand), version: String(version) }));
    }
    return keys.every(key => key in values) ? ok(values) : partial(values, 'Alguns hints não foram liberados.');
  } catch (e) { return partial(values, errorName(e)); }
}
async function canvas(): Promise<Reading> {
  const c = document.createElement('canvas');
  c.width = 240; c.height = 64;
  const ctx = c.getContext('2d');
  const offscreen = await observeOffscreen();
  if (!ctx) return missing('Contexto 2D indisponível.',{offscreen});
  ctx.fillStyle = '#14594e'; ctx.fillRect(0, 0, 240, 64);
  ctx.font = '18px Arial'; ctx.fillStyle = '#faf6ee'; ctx.fillText('Chromium · Canvas 2D', 9, 31);
  ctx.fillStyle = 'rgba(210, 103, 64, 0.65)'; ctx.beginPath(); ctx.arc(179.5, 36.5, 19, 0, Math.PI * 2); ctx.fill();
  try {
    const rgba = ctx.getImageData(0, 0, 240, 64).data;
    return ok({offscreen, width:240, height:64, format:'RGBA8', sha256:await hash(new Uint8Array(rgba).buffer)});
  } catch (e) { return {status:'error',values:{offscreen},note:errorName(e)}; }
}
function glReading(): Reading {
  const values: Fields = {};
  for (const kind of ['webgl', 'webgl2'] as const) {
    const surface = document.createElement('canvas');
    const gl = kind === 'webgl' ? surface.getContext('webgl') : surface.getContext('webgl2');
    if (!gl) { values[kind] = null; continue; }
    try {
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      values[kind] = { vendor: gl.getParameter(gl.VENDOR), renderer: gl.getParameter(gl.RENDERER),
        debugRendererInfo: Boolean(info), version: gl.getParameter(gl.VERSION), shadingLanguageVersion: gl.getParameter(gl.SHADING_LANGUAGE_VERSION),
        unmaskedVendor: info ? gl.getParameter(info.UNMASKED_VENDOR_WEBGL) : null,
        unmaskedRenderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : null,
        maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE), maxRenderbufferSize: gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),
        maxTextureUnits: gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS),
        maxViewportDims: Array.from(gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array),
        extensions: (gl.getSupportedExtensions() ?? []).sort() };
    } finally { gl.getExtension('WEBGL_lose_context')?.loseContext(); }
  }
  if (!values.webgl && !values.webgl2) return missing('Nenhum contexto WebGL foi criado.', values);
  return values.webgl && values.webgl2 ? ok(values) : partial(values, 'Um contexto WebGL está indisponível.');
}
export async function gpuReading(): Promise<Reading> {
  if (!navigator.gpu) return missing('navigator.gpu indisponível.');
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) return missing('A API existe, mas não forneceu adaptador.', { api: true });
  const identifiers = (info: GPUAdapterInfo) => ({
    vendor: info.vendor, architecture: info.architecture, device: info.device, description: info.description,
    subgroupMinSize: info.subgroupMinSize ?? null, subgroupMaxSize: info.subgroupMaxSize ?? null,
    developerDiagnostics: optionalGpuDiagnosticState(info)
  });
  const values: Fields = { api: true, adapterInfoAvailable: Boolean(adapter.info),
    ...(adapter.info ? identifiers(adapter.info) : {}), deviceInfo: null,
    features: Array.from(adapter.features).sort(), maxTextureDimension2D: adapter.limits.maxTextureDimension2D,
    maxBindGroups: adapter.limits.maxBindGroups };
  let device: GPUDevice;
  try { device = await adapter.requestDevice(); }
  catch (error) { return partial(values, 'Falha ao solicitar dispositivo: ' + errorName(error)); }
  try {
    if (device.adapterInfo) values.deviceInfo = identifiers(device.adapterInfo);
    return adapter.info && device.adapterInfo ? ok(values) : partial(values, 'Interface de identificação indisponível.');
  } finally { device.destroy(); }
}
async function audio(): Promise<Reading> {
  if (typeof OfflineAudioContext === 'undefined') return missing('OfflineAudioContext indisponível.');
  const frames = 8192, sampleRate = 44100;
  const ctx = new OfflineAudioContext(1, frames, sampleRate);
  const osc = ctx.createOscillator(), filter = ctx.createBiquadFilter();
  osc.type = 'triangle'; osc.frequency.value = 997;
  filter.type = 'lowpass'; filter.frequency.value = 2200; filter.Q.value = 0.8;
  osc.connect(filter).connect(ctx.destination); osc.start(0); osc.stop(frames / sampleRate);
  const data = (await ctx.startRendering()).getChannelData(0);
  const bytes = new ArrayBuffer(frames * 4), view = new DataView(bytes);
  let power = 0;
  for (let i = 0; i < frames; i++) { view.setFloat32(i * 4, data[i], true); power += data[i] ** 2; }
  return ok({ audioContext: typeof AudioContext === 'function', frames, sampleRate, channels: 1,
    format: 'Float32-LE', rms: Math.sqrt(power / frames), sha256: await hash(bytes) });
}
async function rtc(): Promise<Reading> {
  const values: Fields = { peerConnection: typeof RTCPeerConnection === 'function',
    getUserMedia: typeof navigator.mediaDevices?.getUserMedia === 'function',
    enumerateDevices: typeof navigator.mediaDevices?.enumerateDevices === 'function' };
  let incomplete = false;
  for (const name of ['camera', 'microphone'] as const) {
    try { values[name] = (await navigator.permissions.query({ name: name as PermissionName })).state; }
    catch (e) { values[name] = errorName(e); incomplete = true; }
  }
  if (!values.peerConnection) return missing('RTCPeerConnection indisponível.', values);
  const pc = new RTCPeerConnection({ iceServers: [] });
  try { values.signalingState = pc.signalingState; values.iceGatheringState = pc.iceGatheringState;
    values.iceServers = pc.getConfiguration().iceServers?.length ?? 0;
  } finally { pc.close(); }
  return incomplete ? partial(values, 'Permissão não consultável nesta origem.') : ok(values);
}
type ContextSnapshot = ReturnType<typeof contextValues>;
function compare(child: ContextSnapshot): Reading {
  const main = contextValues(nav);
  const keys = Object.keys(main) as (keyof ContextSnapshot)[];
  const different = keys.filter(key => JSON.stringify(main[key]) !== JSON.stringify(child[key]));
  return ok({ observed: child, differencesFromTop: different });
}
async function worker(): Promise<Reading> {
  if (typeof Worker === 'undefined') return missing('Worker indisponível.');
  const child = new Worker('./worker.js');
  try {
    const data = await bounded(new Promise<{context:ContextSnapshot;offscreen:Awaited<ReturnType<typeof observeOffscreen>>}>((resolve, reject) => {
      child.onmessage = e => resolve(e.data);
      child.onerror = () => reject(new Error('Worker'));
    }), 4000);
    const reading = compare(data.context);
    reading.values.offscreen = data.offscreen;
    return reading;
  } finally { child.terminate(); }
}
async function iframe(): Promise<Reading> {
  const child = document.createElement('iframe'); child.hidden = true; child.title = 'Contexto de diagnóstico'; child.src = './frame.html';
  let receive: (e: MessageEvent) => void = () => {};
  try {
    const data = await bounded(new Promise<ContextSnapshot>(resolve => {
      receive = e => {
        if (e.source === child.contentWindow && e.origin === location.origin && e.data?.kind === 'inspector-frame') resolve(e.data.values);
      };
      window.addEventListener('message', receive);
      document.body.append(child);
    }), 4000);
    return compare(data);
  } finally { window.removeEventListener('message', receive); child.remove(); }
}
const probes: Record<Category, () => Reading | Promise<Reading>> = {
  agent: () => ok({ userAgent: nav.userAgent, platform: nav.platform, vendor: nav.vendor, secureContext: isSecureContext }),
  hints, region: () => {
    const fmt = Intl.DateTimeFormat().resolvedOptions();
    return ok({ ...observeRegion(sampleInstants), locale: fmt.locale, calendar: fmt.calendar,
      numberingSystem: fmt.numberingSystem, timeZone: fmt.timeZone, utcOffsetMinutes: -new Date().getTimezoneOffset() });
  }, screen: () => ok(observeDisplay()),
  hardware: () => {
    const values = { hardwareConcurrency: nav.hardwareConcurrency ?? null, deviceMemory: nav.deviceMemory ?? null };
    return Object.values(values).includes(null) ? partial(values, 'O navegador omitiu uma propriedade.') : ok(values);
  }, canvas, webgl: glReading, webgpu: gpuReading, audio, rtc, worker, iframe
};
export async function measure(): Promise<Report> {
  const categories = {} as Report['categories'];
  await Promise.all((Object.keys(labels) as Category[]).map(async key => {
    try { categories[key] = await bounded(Promise.resolve(probes[key]())); }
    catch (e) { categories[key] = { status: 'error', values: {}, note: errorName(e) }; }
  }));
  return { version: 1, measuredAt: new Date().toISOString(), categories };
}
