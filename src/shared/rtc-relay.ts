export interface RtcRelay {
  endpoint: string;
}

export function validateRtcRelay(value: unknown): RtcRelay | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('WebRTC Manual: configuração TURN inválida.');
  const row = value as Record<string,unknown>;
  if (Object.keys(row).length !== 1 || !Object.hasOwn(row,'endpoint'))
    throw Error('WebRTC Manual: configuração TURN inválida.');
  if (typeof row.endpoint !== 'string') throw Error('WebRTC Manual: informe o servidor TURN.');
  // Explicit TCP prevents offering an unproxied UDP path and disallows embedded credentials.
  if (row.endpoint.length > 320 || /\s/.test(row.endpoint)) throw Error('WebRTC Manual: endereço TURN inválido.');
  const m = /^(turns?):(\[[0-9a-f:]+\]|[a-z0-9.-]+):([1-9]\d{0,4})\?transport=tcp$/i.exec(row.endpoint);
  if (!m || Number(m[3]) > 65535) throw Error('WebRTC Manual: use turn(s):host:porta?transport=tcp.');
  try {
    const url = new URL('http://' + m[2] + ':' + m[3]);
    if (!url.hostname || url.username || url.password || url.pathname !== '/' || /\.\.|^\./.test(url.hostname)) throw Error();
  } catch {throw Error('WebRTC Manual: endereço TURN inválido.');}
  return {endpoint: m[1].toLowerCase()+':'+m[2].toLowerCase()+':'+Number(m[3])+'?transport=tcp'};
}
