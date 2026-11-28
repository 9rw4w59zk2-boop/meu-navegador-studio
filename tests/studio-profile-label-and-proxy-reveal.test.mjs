import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('nome do perfil aparece ao abrir Normal e Avançado, sem exigir opção manual',()=>{
 const engine=readFileSync('src/main/external-engine.ts','utf8');
 const ext=readFileSync('src/main/client-rects-extension.ts','utf8');
 assert.match(engine,/prepareClientRectsExtension\(launchFolder,[\s\S]*?profileName\) : undefined/);
 assert.match(engine,/effective\.mode==='manual'\?effective\.deviceName:undefined,profile\.name\)/);
 assert.match(ext,/default_title:'Perfil: '\+profileName/);
 assert.match(ext,/default_popup:'profile\.html'/);
});
test('host, porta, usuário e senha têm exibição explícita na UI sem alterar o storage',()=>{
 const ui=readFileSync('src/renderer/ProfileList.tsx','utf8');
 const ipc=readFileSync('src/main/profile-manager.ts','utf8');
 assert.match(ui,/p\.proxy\.host/);
 assert.match(ui,/p\.proxy\.port/);
 assert.match(ui,/api\.revealProxyCredentials\(id\)/);
 assert.match(ui,/shownProxies\[p\.id\]/);
 assert.match(ipc,/unseal\(saved\.secret\)/);
});
test('não foi carregado tema Minimal Premium nesta atualização',()=>{
 const shell=readFileSync('src/renderer/StudioShell.tsx','utf8');
 assert.doesNotMatch(shell,/minimal-premium\.css/);
});
