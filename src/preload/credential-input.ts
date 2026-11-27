import { ipcRenderer } from 'electron';

window.addEventListener('DOMContentLoaded', () => {
  const username = document.querySelector<HTMLInputElement>('#username')!;
  const password = document.querySelector<HTMLInputElement>('#password')!;
  if(location.search==='?renewal'){
    document.querySelector('h2')!.textContent='Autorização da API de renovação';
    document.querySelector<HTMLLabelElement>('label[for="username"]')!.hidden=true;
    username.hidden=true;username.value='bearer';
    document.querySelector<HTMLLabelElement>('label[for="password"]')!.textContent='Token Bearer do provedor';
    password.required=true;password.focus();
  }
  document.querySelector('form')!.addEventListener('submit', event => {
    event.preventDefault();
    if(location.search==='?renewal'&&!/^[-A-Za-z0-9._~+/]+=*$/.test(password.value)){
      password.setCustomValidity('Informe um token Bearer válido.');password.reportValidity();
      password.setCustomValidity('');return;
    }
    ipcRenderer.send('credential-input', username.value, password.value);
    username.value = password.value = '';
  });
  document.querySelector('#cancel')!.addEventListener('click', () => window.close());
});
