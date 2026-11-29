import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('nome do perfil segue pelo argumento nativo no Normal e no Avançado',()=>{
 const engine=readFileSync('src/main/external-engine.ts','utf8');
 assert.match(engine,/args\.push\('--studio-profile-name='\+profile\.name\)/);
 assert.match(engine,/\[\.\.\.route,'--studio-profile-name='\+profile\.name\]/);
 // A extensão de Client Rects pode existir para privacidade, mas não
 // deve receber o nome do perfil para representar a identidade visual.
 assert.doesNotMatch(engine,/prepareClientRectsExtension\(launchFolder,[^\n]*profile\.name\)/);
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

test('Modo Normal restaura a sessão do Chromium antes de navegar para about:blank',()=>{
 const engine=readFileSync('src/main/external-engine.ts','utf8');
 const prefs=readFileSync('src/main/normal-preferences.ts','utf8');
 assert.match(engine,/await normalSessionRestore\(folder\)/);
 assert.match(engine,/const nativeSessions=sessions\.some/);
 assert.match(engine,/else if\(nativeSessions\)\{[\s\S]*?--restore-last-session[\s\S]*?urls=\[\]/);
 assert.match(prefs,/session\.restore_on_startup=1/);
});
test('identificador é preparado e fixado somente nas preferências locais do perfil',()=>{
 const ext=readFileSync('src/main/client-rects-extension.ts','utf8');
 assert.match(ext,/pinStudioBadge\(folder,path,profileName\)/);
 assert.match(ext,/pinned_extensions/);
 assert.doesNotMatch(ext,/reg\.exe|HKEY_CURRENT_USER|HKEY_LOCAL_MACHINE/);
});
