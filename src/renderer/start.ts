import { httpsAddress } from '../shared/address';

document.querySelector('form')!.addEventListener('submit', event => {
  event.preventDefault();
  const address = httpsAddress(document.querySelector('input')!.value.trim());
  if (address) location.assign(address.href);
  else document.querySelector('[role="status"]')!.textContent = 'Informe um endereço HTTPS válido.';
});
