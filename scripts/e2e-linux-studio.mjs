#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const userData = '/tmp/studio-e2e-userdata'
const resultPath = '/tmp/studio-e2e-result.json'
const holdMs = Number(process.env.STUDIO_E2E_HOLD_MS || 15000)
rmSync(userData, { recursive: true, force: true })
rmSync(resultPath, { force: true })
mkdirSync(userData, { recursive: true })

const child = spawn(join(root, 'node_modules/.bin/electron'), ['.', `--user-data-dir=${userData}`, '--disable-gpu'], {
  cwd: root,
  env: {
    ...process.env,
    DISPLAY: process.env.DISPLAY || ':1',
    ELECTRON_ENABLE_LOGGING: '1',
    STUDIO_E2E_OPEN: '1',
    STUDIO_E2E_HOLD_MS: String(holdMs),
    STUDIO_E2E_RESULT: resultPath,
    STUDIO_CHROME: process.env.STUDIO_CHROME || '/usr/bin/google-chrome-stable',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
})
child.stdout.on('data', (d) => process.stdout.write(d))
child.stderr.on('data', (d) => process.stdout.write(d))

const deadline = Date.now() + holdMs + 120_000
while (Date.now() < deadline) {
  if (existsSync(resultPath)) break
  await new Promise((r) => setTimeout(r, 500))
}
try { child.kill('SIGTERM') } catch {}
await new Promise((r) => setTimeout(r, 1000))
try { child.kill('SIGKILL') } catch {}

if (!existsSync(resultPath)) {
  console.error('E2E FAIL: sem resultado')
  process.exit(2)
}
const result = JSON.parse(readFileSync(resultPath, 'utf8'))
const minAlive = Number(process.env.STUDIO_E2E_MIN_ALIVE_MS || 8000)
const alive = Number(result.aliveMs || 0)
console.log('\n=== STUDIO LINUX E2E ===')
console.log(JSON.stringify(result, null, 2))
if (!result.ok || alive < minAlive) {
  console.error(`E2E FAIL: ok=${result.ok} aliveMs=${alive} (mínimo ${minAlive}ms)`)
  process.exit(1)
}
process.exit(0)
