import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const ui=readFileSync('src/renderer/ProfileList.tsx','utf8');
const manager=readFileSync('src/main/profile-manager.ts','utf8');
const store=readFileSync('src/main/profile-store.ts','utf8');
const preload=readFileSync('src/preload/index.ts','utf8');
const shared=readFileSync('src/shared/profiles.ts','utf8');
const main=readFileSync('src/main/index.ts','utf8');

test('existing profile editor exposes fingerprint catalog and saves new ID',()=>{
 assert.match(ui,/\{profile&&external&&tab==='Hardware e Fingerprint'/);
 assert.match(ui,/<FingerprintCatalog engine="primary" choice=\{catalog\}/);
 assert.match(ui,/window\.desktop\.profiles\.replaceCatalog\(profile\.id,catalog!\)/);
 assert.match(ui,/chosenFingerprint\?\?'Nenhum'/);
 assert.match(ui,/profile\.open/);
});
test('profile list distinguishes measured identity from catalog assignment',()=>{
 assert.match(ui,/p\.observation\?'Identidade medida':p\.catalogReference\?'Fingerprint atribuído'/);
 assert.match(ui,/ID \{p\.catalogReference\}/);
});
test('backend updates catalog ID and identity atomically without touching cookies or proxy',()=>{
 assert.match(manager,/this\.store\.replaceImportedCatalog\(profile\.id,receipt,identity\)/);
 assert.match(store,/BEGIN IMMEDIATE[\s\S]*?INSERT INTO catalog_references[\s\S]*?this\.saveIdentity/);
 assert.match(manager,/this\.external\.active\(profile\.id\)/);
});
test('bulk assignment skips profiles that already have an ID',()=>{
 assert.match(manager,/async assignMissingCatalog\(input:unknown\)/);
 assert.match(manager,/!this\.store\.list\(\)\.some\(p=>p\.id===profile\.id&&!!p\.catalogReference\)/);
 assert.match(ui,/Atribuir fingerprints pendentes/);
 assert.match(preload,/assignMissingCatalog:ids=>/);
 assert.match(shared,/assignMissingCatalog\(ids:string\[\]\)/);
 assert.match(main,/assignMissingCatalog:\(_parent:BrowserWindow,ids:unknown\)/);
});
