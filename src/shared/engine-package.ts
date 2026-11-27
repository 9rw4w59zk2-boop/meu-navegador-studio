export const maxPackageBytes = 4 * 1024 ** 3;
export interface PackageCheck {bytes:number;actual:string;matches:boolean}
export function parseExpectedHash(input: unknown): string {
  if(typeof input!=='string'||!/^\s*[a-fA-F0-9]{64}\s*$/.test(input)||input.length>80)throw Error('Informe o SHA-256 de 64 caracteres publicado pela fonte confiável.');
  return input.trim().toLowerCase();
}
