#!/usr/bin/env node
/**
 * Padrão de entrega Studio: build → E2E Linux open-alive → zip.
 * Sem PASS (ok:true e aliveMs ≥ mínimo), não gera pacote.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

const root = new URL('..', import.meta.url).pathname
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const version = pkg.version
const holdMs = Number(process.env.STUDIO_E2E_HOLD_MS || 15000)
const minAlive = Number(process.env.STUDIO_E2E_MIN_ALIVE_MS || 8000)
const skipE2e = process.env.STUDIO_DELIVER_SKIP_E2E === '1'
const outDir = process.env.STUDIO_DELIVER_OUT || '/opt/cursor/artifacts'
const zipName = `Meu-Navegador-Studio-${version}-fonte.zip`
const zipPath = join(outDir, zipName)
const resultPath = '/tmp/studio-e2e-result.json'

function run(cmd, args, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: root,
      env: { ...process.env, ...env },
      stdio: 'inherit',
    })
    child.on('error', reject)
    child.on('exit', (code) => (code === 0 ? resolve() : reject(Error(`${cmd} ${args.join(' ')} exit ${code}`))))
  })
}

console.log(`\n=== DELIVER FONTE ${version} (padrão: build + E2E open-alive) ===\n`)

await run('npm', ['run', 'build'])

if (skipE2e) {
  console.error('RECUSADO: STUDIO_DELIVER_SKIP_E2E não é permitido no padrão de entrega.')
  process.exit(3)
}

rmSync(resultPath, { force: true })
await run('npm', ['run', 'test:e2e-linux'], {
  DISPLAY: process.env.DISPLAY || ':1',
  STUDIO_E2E_HOLD_MS: String(holdMs),
})

if (!existsSync(resultPath)) {
  console.error('DELIVER FAIL: E2E sem resultado — zip NÃO gerado.')
  process.exit(2)
}
const result = JSON.parse(readFileSync(resultPath, 'utf8'))
const alive = Number(result.aliveMs || 0)
if (!result.ok || alive < minAlive) {
  console.error(`DELIVER FAIL: E2E não passou (ok=${result.ok} aliveMs=${alive} min=${minAlive}) — zip NÃO gerado.`)
  process.exit(1)
}
console.log(`E2E PASS: aliveMs=${alive} (≥${minAlive})`)

mkdirSync(outDir, { recursive: true })
rmSync(zipPath, { force: true })

const excludeArgs = [
  '-x', 'node_modules/*',
  '-x', 'dist/*',
  '-x', 'test-results/*',
  '-x', 'runtime/*',
  '-x', 'release/*',
  '-x', '.git/*',
  '-x', 'BAIXE-AQUI*',
  '-x', 'Meu-Navegador-Studio-*-fonte.zip',
  '-x', 'Meu-Navegador-Studio-*-Linux.zip',
  '-x', 'entregas/*',
  '-x', 'ATUALIZAR-*.txt',
  '-x', 'resources/engine-packages/privacy160-160.0.8176.0-*.zip',
]
execFileSync(
  'zip',
  ['-r', '-q', zipPath, '.', ...excludeArgs],
  { cwd: root, stdio: 'inherit' },
)

const notePath = join(outDir, `ATUALIZAR-${version}.txt`)
const note = `Meu Navegador Studio ${version} — entrega padrão (Linux E2E)
============================================================

Gate de entrega (obrigatório):
  npm run build
  DISPLAY=:1 npm run test:e2e-linux
  → ok:true e perfil aberto ≥8s

Nesta máquina: E2E PASS (aliveMs=${alive}).

O que mudou nesta versão:
- Launch estável de novo: launchPersistentContext (spawn+CDP da 0.4.7
  fechava o browser ao abrir — revertido).
- Mantém catálogo CPU/RAM distintos, WebGL do fingerprint, webdriver
  oculto e limpeza de ruído (0.4.4–0.4.6).
- Script npm run deliver:fonte = build + E2E + zip (sem PASS, sem zip).

PowerShell (use npm.cmd):
  npm.cmd ci
  npm.cmd run build
  npm.cmd start

Crie perfil NOVO pelo catálogo se for retestar fingerprint.
`
writeFileSync(notePath, note)

const gatePath = join(outDir, `E2E-GATE-${version}.json`)
writeFileSync(gatePath, JSON.stringify({ version, ok: true, aliveMs: alive, minAlive, zip: zipName, at: new Date().toISOString() }, null, 2) + '\n')

console.log(`\n=== DELIVER OK ===`)
console.log(zipPath)
console.log(notePath)
console.log(JSON.stringify({ ok: true, version, aliveMs: alive, zip: zipName }, null, 2))
