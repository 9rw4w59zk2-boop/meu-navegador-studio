import { createHash } from 'node:crypto';
import { open } from 'node:fs/promises';
import type { PackageCheck } from '../shared/engine-package';
import { parseExpectedHash, maxPackageBytes } from '../shared/engine-package';

export async function verifyEnginePackage(file: string, expected: unknown): Promise<PackageCheck> {
  const digest = parseExpectedHash(expected);
  const fd = await open(file, 'r');
  try {
    const before = await fd.stat({bigint:true});
    if (!before.isFile() || before.size === 0n || before.size > BigInt(maxPackageBytes)) throw Error('Selecione um arquivo regular de até 4 GiB.');
    const hash = createHash('sha256'); let bytes = 0;
    for await (const chunk of fd.createReadStream({autoClose:false})) {
      bytes += chunk.length;
      if (bytes > maxPackageBytes) throw Error('Arquivo acima do limite.');
      hash.update(chunk);
    }
    const after = await fd.stat({bigint:true});
    if (before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs || BigInt(bytes)!==before.size) throw Error('O arquivo mudou durante a verificação.');
    const actual = hash.digest('hex');
    return {bytes, actual, matches: actual===digest};
  } finally { await fd.close(); }
}
