import { safeStorage } from 'electron';
import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';
import { readFileSync, writeFileSync, copyFileSync, renameSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

const HEADER = Buffer.from('STUDIO-PRIVATE-1\n');
const LOCAL_HEADER = Buffer.from('STUDIO-PRIVATE-L1\n');

function ensureOsVault() {
  if (safeStorage.isEncryptionAvailable()) return true;
  try {
    const api = safeStorage as typeof safeStorage & { setUsePlainTextEncryption?: (v: boolean) => void };
    api.setUsePlainTextEncryption?.(true);
  } catch { /* older Electron */ }
  return safeStorage.isEncryptionAvailable();
}

function localKey(path: string) {
  const keyFile = join(dirname(path), '.studio-private.key');
  mkdirSync(dirname(keyFile), { recursive: true, mode: 0o700 });
  if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(32), { mode: 0o600 });
  return createHash('sha256').update(readFileSync(keyFile)).digest();
}

function decryptLocal<T>(path: string, body: Buffer): T {
  const iv = body.subarray(0, 12);
  const tag = body.subarray(12, 28);
  const data = body.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', localKey(path), iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(data), decipher.final()]);
  return JSON.parse(plain.toString('utf8')) as T;
}

function encryptLocal(path: string, value: unknown): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', localKey(path), iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return Buffer.concat([LOCAL_HEADER, iv, cipher.getAuthTag(), enc]);
}

/** Configurações com credenciais pertencem só ao Avançado e ficam cifradas pelo SO. */
export function readPrivateJson<T>(path: string, fallback: T): T {
  if (!existsSync(path)) return fallback;
  const decode = (file: string) => {
    const data = readFileSync(file);
    if (data.subarray(0, LOCAL_HEADER.length).equals(LOCAL_HEADER))
      return decryptLocal<T>(file, data.subarray(LOCAL_HEADER.length));
    if (!data.subarray(0, HEADER.length).equals(HEADER)) throw Error('Arquivo privado com formato inválido.');
    if (!ensureOsVault()) throw Error('A proteção de dados do Windows não está disponível.');
    return JSON.parse(safeStorage.decryptString(data.subarray(HEADER.length))) as T;
  };
  try {
    return decode(path);
  } catch (error) {
    if (existsSync(path + '.bak')) return decode(path + '.bak');
    throw error;
  }
}
export function writePrivateJson(path: string, value: unknown) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  let data: Buffer;
  if (ensureOsVault()) {
    data = Buffer.concat([HEADER, safeStorage.encryptString(JSON.stringify(value))]);
  } else if (process.platform !== 'win32') {
    data = encryptLocal(path, value);
  } else {
    throw Error('A proteção de dados do Windows não está disponível. As credenciais não foram gravadas.');
  }
  writeFileSync(path + '.tmp', data, { mode: 0o600 });
  if (existsSync(path)) {
    try {
      const old = readFileSync(path);
      if (old.subarray(0, HEADER.length).equals(HEADER)) {
        if (!ensureOsVault()) throw Error('no os vault');
        JSON.parse(safeStorage.decryptString(old.subarray(HEADER.length)));
      } else if (old.subarray(0, LOCAL_HEADER.length).equals(LOCAL_HEADER)) {
        decryptLocal(path, old.subarray(LOCAL_HEADER.length));
      } else throw Error('bad header');
      copyFileSync(path, path + '.bak');
    } catch {
      copyFileSync(path, path + '.corrupt-' + Date.now());
    }
  }
  renameSync(path + '.tmp', path);
}
