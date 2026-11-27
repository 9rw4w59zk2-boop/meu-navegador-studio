/** Canonical page address shared by the renderer, IPC validation and persistence. */
export function normalizeSite(value: unknown, optional = false): string {
  const error = () => new Error('Informe um site válido, como www.exemplo.com ou https://exemplo.com. Espaços, credenciais e outros protocolos não são aceitos.')
  if (typeof value !== 'string' || value.length > 4096) throw error()
  const source = value.trim()
  if (!source && optional) return ''
  if (!source || /[\s\\\u0000-\u001f\u007f\p{Cf}]/u.test(source)) throw error()

  const explicitHttp = /^https?:\/\//i.test(source)
  const address = explicitHttp ? source : `https://${source}`
  const authority = (explicitHttp ? source.replace(/^https?:\/\//i, '') : source).split(/[/?#]/, 1)[0]
  if (!authority || authority.includes('@') || authority.includes('%')) throw error()

  // Parsing the authority first prevents WHATWG URL repairs of malformed inputs,
  // alternate numeric IPv4 syntax, schemeless credentials and unsupported schemes.
  let rawHost: string
  let rawPort: string | undefined
  if (authority.startsWith('[')) {
    const match = /^\[([a-f\d:.]+)\](?::(\d{1,5}))?$/i.exec(authority)
    if (!match) throw error()
    rawHost = `[${match[1]}]`; rawPort = match[2]
  } else {
    const match = /^([^:]+)(?::(\d{1,5}))?$/.exec(authority)
    if (!match) throw error()
    rawHost = match[1]; rawPort = match[2]
  }
  if (rawPort !== undefined && (Number(rawPort) < 1 || Number(rawPort) > 65535)) throw error()
  let url: URL
  try { url = new URL(address) } catch { throw error() }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw error()

  const host = url.hostname.toLowerCase()
  if (rawHost.startsWith('[')) {
    if (!host.startsWith('[') || !host.endsWith(']') || !host.includes(':')) throw error()
  } else if (/^\d+(?:\.\d+){3}$/.test(host)) {
    const parts = rawHost.split('.')
    if (parts.length !== 4 || parts.some(part => !/^(?:0|[1-9]\d{0,2})$/.test(part) || Number(part) > 255)) throw error()
  } else {
    const domain = host.replace(/\.$/, '')
    if (!explicitHttp && domain !== 'localhost' && !domain.includes('.')) throw error()
    if (!domain || domain.length > 253 || domain.split('.').some(label => !/^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(label))) throw error()
  }
  return url.href
}
