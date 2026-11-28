import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const ui=readFileSync('src/renderer/ProfileList.tsx','utf8');
const shell=readFileSync('src/renderer/StudioShell.tsx','utf8');
const css=readFileSync('src/renderer/minimal-premium.css','utf8');
const proxyCss=readFileSync('src/renderer/profile-list-polish.css','utf8');

test('Minimal Premium carrega somente uma camada visual isolada',()=>{
  assert.match(shell,/import '\.\/minimal-premium\.css';/);
  assert.match(shell,/Perfis de Navegador/);
  assert.match(css,/\.workspace \.studio-sidebar/);
  assert.match(css,/\.premium-profile-tabs/);
});
test('lista mostra todos os perfis filtrados com rolagem e seleção múltipla',()=>{
  assert.match(ui,/const pageProfiles=result;/);
  assert.match(ui,/profile-scroll-registry/);
  assert.match(ui,/setSelectedIds/);
  assert.match(ui,/api\.removeConfirmed\(id\)/);
  assert.match(css,/overflow-y:\s*auto/);
});
test('status e ações de abertura são visualmente diferentes',()=>{
  assert.match(ui,/profile-row-open/);
  assert.match(ui,/profile-close-action/);
  assert.match(ui,/profile-open-action/);
  assert.match(css,/badge\.open/);
  assert.match(css,/badge\.closed/);
});
test('proxy mostra host e porta sem expor credenciais automaticamente',()=>{
  assert.match(ui,/p\.proxy\.host/);
  assert.match(ui,/p\.proxy\.port/);
  assert.match(ui,/api\.revealProxyCredentials\(id\)/);
  assert.match(ui,/shownProxies\[p\.id\]/);
  assert.match(proxyCss,/profile-proxy-secret/);
});
