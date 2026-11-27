import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { resumePackage } from '../src/main/engine-download.mjs';

const asset = 'https://release-assets.githubusercontent.com/github-production-release-asset/example?sig=fixture';
const release = 'https://github.com/9rw4w59zk2-boop/meu-navegador-studio/releases/download/motores-chromium/privacy159-159.0.8154.33-6e48b77edf63f242.zip';
const bytes = Buffer.from('zip-fixture');
const digest = createHash('sha256').update(bytes).digest('hex');

function response(status, headers, body) {
  return { status, headers: new Headers(headers), body };
}

test('retoma um pacote da release de motores pelo CDN do GitHub e confere o hash', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'studio-motores-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const output = join(dir, 'partial');
  await writeFile(output, bytes.subarray(0, 3));
  let closed = false;
  const calls = [];
  const result = await resumePackage(release, digest, output, {
    size: bytes.length,
    request: async (url, options) => {
      calls.push(url.href);
      assert.equal(options.offset, 3);
      if (url.href === release) return { ...response(302, { location: asset }), close: () => { closed = true; } };
      assert.ok(closed);
      return response(206, { 'content-range': `bytes 3-${bytes.length - 1}/${bytes.length}` }, [bytes.subarray(3)]);
    }
  });
  assert.deepEqual(calls, [release, asset]);
  assert.equal(result.sha256, digest);
  assert.deepEqual(await readFile(output), bytes);
});

test('recusa redirecionamentos de outros repositórios, CDNs inesperados e múltiplos saltos', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'studio-motores-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const cases = [
    [release.replace('meu-navegador-studio', 'outro'), asset, 1],
    [release, asset.replace('release-assets.githubusercontent.com', 'example.org'), 1],
    [release, asset, 2]
  ];
  for (const [index, [source, target, expectedCalls]] of cases.entries()) {
    let calls = 0;
    await assert.rejects(resumePackage(source, digest, join(dir, String(index)), {
      size: bytes.length,
      request: async () => {
        calls++;
        return response(302, { location: target });
      }
    }));
    assert.equal(calls, expectedCalls);
  }
});
