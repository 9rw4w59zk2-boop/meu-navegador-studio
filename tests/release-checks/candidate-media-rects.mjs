import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const root = await mkdtemp(join(tmpdir(), 'studio-media-rects-'));
let folder = join(root, 'profile');
let context;
const server = createServer((req, res) => res.end('<!doctype html><p style="width:121.046875px">Geometry</p>'));
try {
  await mkdir(folder);
  const helper = join(root, 'extension.mjs');
  await build({entryPoints:['src/main/client-rects-extension.ts'], bundle:true, platform:'node', format:'esm', outfile:helper});
  const {prepareClientRectsExtension} = await import(pathToFileURL(helper));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  let original, protectedRects, ids;
  for (const phase of ['native', 'enabled', 'restart', 'moved', 'disabled']) {
    if (phase === 'moved') {
      const moved = join(root, 'renamed');
      await rename(folder, moved);
      folder = moved;
    }
    const enabled = !['native','disabled'].includes(phase);
    const ext = await prepareClientRectsExtension(folder, enabled, undefined, enabled ? 'QA' : undefined);
    context = await chromium.launchPersistentContext(folder, {executablePath:process.env.STUDIO_PRIVACY160_CHROME,
      headless:true, chromiumSandbox:true, ignoreDefaultArgs:['--disable-extensions'],
      args:['--use-fake-device-for-media-stream', ...(ext ? ['--load-extension='+ext] : [])]});
    const page = context.pages()[0];
    await page.goto(origin);
    const rects = await page.evaluate(() => {
      const p = document.querySelector('p'), range = document.createRange();
      range.selectNodeContents(p);
      return [p,range].flatMap(x => [x.getBoundingClientRect(),x.getClientRects()[0]].map(r=>[r.x,r.y,r.width,r.height]));
    });
    if (phase === 'native') original = rects;
    else if (phase === 'enabled') { assert.notDeepEqual(rects, original); protectedRects = rects; }
    else assert.deepEqual(rects, enabled ? protectedRects : original);
    const before = await page.evaluate(async () => (await navigator.mediaDevices.enumerateDevices()).map(d=>d.label));
    assert.ok(before.every(label => !label));
    await context.grantPermissions(['camera','microphone'], {origin});
    const result = await page.evaluate(async () => {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const stream = await navigator.mediaDevices.getUserMedia({video:true,audio:true});
      try {
        return stream.getTracks().map(t => {
          const id=t.getSettings().deviceId;
          const device=devices.find(d=>d.kind===t.kind+'input' && d.deviceId===id);
          return {id,kind:t.kind,state:t.readyState,track:t.label,device:device?.label,serialized:device?.toJSON().label};
        });
      } finally { stream.getTracks().forEach(t=>t.stop()); }
    });
    assert.deepEqual(result.map(r=>r.kind).sort(), ['audio','video']);
    for (const r of result) {
      assert.ok(r.id && r.track && r.device);
      assert.equal(r.state,'live');
      assert.equal(r.device,r.track);
      assert.equal(r.serialized,r.device,'O dispositivo serializado deve apresentar o mesmo rótulo');
      assert.equal(r.track.startsWith('QA '),enabled);
    }
    const current=result.map(r=>r.id).sort();
    if(ids) assert.deepEqual(current,ids);
    ids=current;
    await context.clearPermissions();
    await context.close(); context=undefined;
    console.log(phase+' OK');
  }
} finally {
  await context?.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true,maxRetries:4});
}
