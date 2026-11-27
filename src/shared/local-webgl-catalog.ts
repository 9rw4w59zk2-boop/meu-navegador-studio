import catalog from '../../webgl-fingerprints-210.json';
import { labelKeys, type LocalWebgl } from './identity';

export function drawLocalWebgl(previousRenderer?: string): LocalWebgl {
  const choices = catalog.filter(row => row.unmaskedRenderer !== previousRenderer);
  if (!choices.length) throw Error('O catálogo local precisa de um renderizador diferente.');
  const {vendor, renderer, unmaskedVendor, unmaskedRenderer} = choices[Math.floor(Math.random() * choices.length)];
  return { mode:'mask', vendor, renderer, unmaskedVendor, unmaskedRenderer };
}

export function isCatalogSelection(selection: LocalWebgl): boolean {
  return catalog.some(row => labelKeys.every(key => row[key] === selection[key]));
}
