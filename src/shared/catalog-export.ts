import {catalogFileLimit,decodeCatalog,encodeCatalog} from './reference-catalog';

/** Accept only the summary schema and serialize again to remove extra data. */
export function normalizeCatalogExport(input:unknown):string{
  if(typeof input!=='string'||input.length>catalogFileLimit||new TextEncoder().encode(input).length>catalogFileLimit)throw Error('Resumo inválido ou acima do limite.');
  return encodeCatalog(decodeCatalog(JSON.parse(input)));
}
