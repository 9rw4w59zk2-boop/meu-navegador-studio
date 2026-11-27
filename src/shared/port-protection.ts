/** Portas de destino cuja conexão é recusada pelo intermediário de proxy do perfil.
 * NÃO é firewall do Windows; sem rota proxy o controle não pode ser aplicado.
 */
export const missingPortProtectionRoute = 'Proteção de portas exige proxy configurado.';
export const commonProtectedPorts = [3389, 5900, 5800, 7070, 6568, 5938, 63333, 5901, 5902, 5903] as const;
export function validateProtectedPorts(input: unknown): number[] | undefined {
  if (input === undefined) return undefined;
  if (!Array.isArray(input) || input.length < 1 || input.length > 64 ||
      input.some(port=>typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) ||
      new Set(input).size !== input.length)
    throw Error('Portas protegidas: informe de 1 a 64 portas válidas e sem repetição (1–65535).');
  return [...input].sort((a,b)=>a-b);
}
export function parseProtectedPorts(text:string):number[] | undefined {
  if (!text.trim()) return undefined;
  const tokens=text.trim().split(/[\s,;]+/);
  if (tokens.some(token=>!/^\d+$/.test(token))) throw Error('Portas protegidas: use números separados por vírgulas.');
  return validateProtectedPorts(tokens.map(Number));
}
export function portIsProtected(port: number, protectedPorts?: readonly number[]): boolean {
  return protectedPorts?.includes(port) ?? false;
}
