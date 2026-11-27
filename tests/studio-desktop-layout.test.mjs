import assert from 'node:assert/strict'
import test from 'node:test'
import {build} from 'esbuild'

const result = await build({
  stdin: {
    contents: `export * from './src/shared/desktop-layout';`,
    resolveDir: process.cwd(), loader: 'ts'
  }, bundle: true, platform: 'node', format: 'esm', write: false, logLevel: 'silent'
})
const mod = await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'))

test('layout personalizado gera o formato Privacy160DesktopLayout', () => {
  const args = mod.privacy160DesktopLayout({screen:'1920x1080', viewport:'960x640'})
  assert.equal(
    args.feature,
    'Privacy160DesktopLayout:width/1920/height/1080/viewWidth/960/viewHeight/640'
  )
  assert.equal(args.windowSizeArg, '--window-size=960,740')
})

test('fingerprint com layout não usa setViewportSize / DeviceMetricsOverride', () => {
  assert.equal(mod.playwrightViewportAllowed({screen:'1920x1080', viewport:'960x640'}), false)
  assert.equal(mod.playwrightViewportAllowed(null), true)
  assert.equal(mod.playwrightViewportAllowed(undefined), true)
})

test('conteúdo divergente não é motivo para matar o Chromium', () => {
  assert.equal(mod.contentMatchesLayoutViewport({width:1,height:1},{screen:'1920x1080',viewport:'960x640'}), false)
  assert.equal(mod.contentMatchesLayoutViewport({width:960,height:640},{screen:'1920x1080',viewport:'960x640'}), true)
})

test('geometrySpoofInitArgs espelha screen/viewport sem CDP', () => {
  const g = mod.geometrySpoofInitArgs({screen:'1280x720', viewport:'1200x700'})
  assert.deepEqual(g, {screenWidth:1280,screenHeight:720,innerWidth:1200,innerHeight:700,outerWidth:1200,outerHeight:800})
})
