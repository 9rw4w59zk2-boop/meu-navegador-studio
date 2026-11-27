export function httpsAddress(value: unknown): URL | undefined {
  if (typeof value !== 'string' || value.length > 8192 || !/^https:\/\//i.test(value)) return;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && url.hostname && !url.username && !url.password) return url;
  } catch { /* Reject malformed input. */ }
}

export function normalizeHome(value: unknown): string {
  const invalid = 'Informe um domínio ou um endereço HTTPS sem credenciais.';
  if (typeof value !== 'string') throw Error(invalid);
  const input = value.trim();
  if (!input) return '';
  if (/[\s\\\u0000-\u001f\u007f]/u.test(input)) throw Error(invalid);
  const explicit = /^https:\/\//i.test(input);
  if (!explicit && !/^(?:[\p{L}\p{N}-]+\.)+[\p{L}\p{N}-]+(?::\d+)?(?:[/?#]|$)/u.test(input))
    throw Error(invalid);
  const full = explicit ? input : 'https://' + input;
  const address = httpsAddress(full);
  if (!address || !/^https:\/\/[^/@?#]+(?:[/?#]|$)/i.test(full)) throw Error(invalid);
  return address.href === address.origin + '/' ? address.origin : address.href;
}
