// Telemetria somente leitura do computador que executa o Studio.
// Não altera o Windows, não consulta páginas e não lê dados dos perfis.
import os from 'node:os';
import {execFile} from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';

export function cpuPercent(previous, current) {
  if (!previous || previous.length !== current.length) return null;
  let total = 0, idle = 0;
  for (let i = 0; i < current.length; i++) {
    const a = previous[i].times, b = current[i].times;
    for (const key of ['user', 'nice', 'sys', 'idle', 'irq']) {
      const delta = b[key] - a[key];
      if (!Number.isFinite(delta) || delta < 0) return null;
      total += delta;
      if (key === 'idle') idle += delta;
    }
  }
  return total > 0 ? Math.round(100 * (total - idle) / total) : null;
}
const numberOrNull = (value) => {
  const str = String(value ?? '').trim();
  if (!/^\d+(?:\.\d+)?$/.test(str)) return null;
  const n = Number(str);
  return Number.isFinite(n) ? n : null;
};
export function parseNvidia(text) {
  return String(text).split(/\r?\n/).filter(line => line.trim()).flatMap(line => {
    const parts = line.split(',').map(part => part.trim());
    if (parts.length !== 5 || !parts[0]) return [];
    const [name, util, used, total, temp] = parts;
    const usage = numberOrNull(util), temperature = numberOrNull(temp);
    return [{name, utilizationPercent: usage !== null && usage <= 100 ? usage : null,
      vramUsedMiB: numberOrNull(used), vramTotalMiB: numberOrNull(total), temperatureC: temperature}];
  });
}
const run = (file, args) => new Promise(resolve => {
  execFile(file, args, {windowsHide: true, timeout: 4000, maxBuffer: 128 * 1024}, (error, stdout) => resolve(error ? null : stdout));
});
function nvidiaExecutable() {
  if (process.platform !== 'win32') return 'nvidia-smi';
  const candidates = [path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'nvidia-smi.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'NVIDIA Corporation', 'NVSMI', 'nvidia-smi.exe')];
  return candidates.find(file => fs.existsSync(file)) ?? null;
}
export function createHostTelemetry({readCpus = os.cpus, totalmem = os.totalmem, freemem = os.freemem, readGpu = async () => {
  const exe = nvidiaExecutable();
  if (!exe) return [];
  const stdout = await run(exe, ['--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu', '--format=csv,noheader,nounits']);
  return stdout === null ? [] : parseNvidia(stdout);
}, now = Date.now, gpuCacheMs = 5000} = {}) {
  let previous = null, gpuAt = -Infinity, gpus = [], pending = null;
  return async function sample() {
    const cpus = readCpus();
    const usage = cpuPercent(previous, cpus);
    previous = cpus.map(cpu => ({times: {...cpu.times}}));
    const total = totalmem(), free = freemem();
    if (!pending && now() - gpuAt >= gpuCacheMs) {
      pending = Promise.resolve().then(readGpu).then(value => {gpus = Array.isArray(value) ? value : [];}, () => {gpus = [];})
        .finally(() => {gpuAt = now(); pending = null;});
    }
    if (pending) await pending;
    return {sampledAt: now(), cpu: {model: cpus[0]?.model ?? null, logicalCount: cpus.length, utilizationPercent: usage, temperatureC: null},
      memory: {totalBytes: total, usedBytes: Math.max(0, total - free)}, gpus: gpus.map(gpu => ({...gpu}))};
  };
}
