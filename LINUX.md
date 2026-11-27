# Studio — Linux runtime

Base: Meu Navegador Studio **0.4.2** (fonte estável). Adaptação mínima para rodar no Linux:

- `safeStorage` / vault local do Avançado
- `ensureIdle` sem PowerShell
- motor: Chrome/Chromium do host (`STUDIO_CHROME`)
- launch com `--no-sandbox` no Linux

No Windows o caminho Privacy160 managed-engines permanece igual.

## Padrão de entrega (obrigatório)

**Sempre** antes de mandar zip/update ao usuário:

1. `npm run build`
2. `DISPLAY=:1 npm run test:e2e-linux` com **PASS** (`ok: true`, perfil aberto ≥8s)
3. Só então gerar/enviar o pacote

Atalho que enforça o gate (sem PASS → sem zip):

```bash
DISPLAY=:1 npm run deliver:fonte
```

Manual:

```bash
npm ci && npm run build
DISPLAY=:1 STUDIO_E2E_HOLD_MS=15000 npm run test:e2e-linux
# conferir /tmp/studio-e2e-result.json → ok:true e aliveMs ≥ 8000
```

No Windows (PowerShell), use `npm.cmd` — não `npm`.

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd start
```
