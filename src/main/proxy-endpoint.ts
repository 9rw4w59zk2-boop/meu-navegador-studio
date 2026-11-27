import {isIP} from 'node:net';
import type {ProxyEndpoint} from '../shared/proxy';

export function endpointOf(value: unknown): ProxyEndpoint {
  if (!value || typeof value !== 'object') throw new Error('Configuração de proxy inválida.');
  const { scheme, host, port } = value as Record<string, unknown>;
  if (scheme !== 'https' && scheme !== 'http' && scheme !== 'socks5') throw new Error('Protocolo inválido.');
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Porta inválida.');
  if (typeof host !== 'string' || !host || host.length > 253) throw new Error('Host inválido.');
  const raw = host.toLowerCase();
  const literal = raw.startsWith('[') && raw.endsWith(']') ? raw.slice(1, -1) : raw;
  const ipv6 = isIP(literal) === 6 && !literal.includes('%');
  if (!ipv6 && !raw.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))
    throw new Error('Use um host DNS ou endereço IP válido.');
  let canonical: string;
  try { canonical = new URL('http://' + (ipv6 ? '[' + literal + ']' : raw)).hostname; }
  catch { throw new Error('Host inválido.'); }
  return { scheme, host: canonical, port };
}

