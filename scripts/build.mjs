import { build } from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';

await mkdir('dist', { recursive: true });
await Promise.all([
  build({
    entryPoints: { main: 'src/main/index.ts', preload: 'src/preload/index.ts',
      'credential-input': 'src/preload/credential-input.ts', 'inspector-preload': 'src/preload/inspector.ts' },
    bundle: true, platform: 'node', format: 'cjs', external: ['electron', 'playwright-core', 'electron-updater'],
    outdir: 'dist', outExtension: { '.js': '.cjs' }
  }),
  build({
    entryPoints: ['src/renderer/index.tsx'], bundle: true, platform: 'browser',
    outfile: 'dist/ui.js', jsx: 'automatic', minify: true,
    define: { 'process.env.NODE_ENV': '"production"' }
  }),
  copyFile('resources/branding/Meu-Navegador.ico','dist/Meu-Navegador.ico'),
  copyFile('src/renderer/index.html', 'dist/index.html'),
  build({ entryPoints: { 'normal-agent':'src/inspector/normal-agent.ts', inspector: 'src/inspector/page.tsx', worker: 'src/inspector/worker.ts', frame: 'src/inspector/frame.ts' },
    bundle: true, outdir: 'dist', jsx: 'automatic', minify: true, define: { 'process.env.NODE_ENV': '"production"' } }),
  copyFile('src/inspector/index.html', 'dist/inspector.html'),
  copyFile('src/inspector/frame.html', 'dist/frame.html'),
  ...['index.html','app.js','pintura.js'].map(file =>
    copyFile('src/inspector/compatibilidade/'+file,'dist/compat-'+file)),
  copyFile('src/inspector/Ahem.ttf', 'dist/Ahem.ttf'),
  copyFile('src/inspector/inspector.css', 'dist/inspector.css'),
  copyFile('src/renderer/credentials.html', 'dist/credentials.html'),
  build({ entryPoints: ['src/renderer/start.ts'], bundle: true, outfile: 'dist/start.js' }),
  copyFile('src/renderer/start.html', 'dist/start.html'),
  copyFile('src/renderer/style.css', 'dist/style.css'),
  copyFile('src/renderer/workspace.css', 'dist/workspace.css')
]);
