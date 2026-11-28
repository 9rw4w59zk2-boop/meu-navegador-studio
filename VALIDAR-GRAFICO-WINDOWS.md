# Validar no Windows — WebGL/WebGPU (branch cursor/grafico-webgl-webgpu-0e73)

```powershell
npm.cmd ci
npm.cmd run typecheck
npm.cmd run build
npm.cmd run test:modules
npm.cmd start
```

Use perfis **temporários** (não os pessoais). Chromium **160.0.8176.0** aprovado.

1. Criar 2 perfis Avançado pelo catálogo (ex.: dolphin-5665 / 5663).
2. Abrir cada um ≥30 s (sem fechar sozinho).
3. Medir WebGL 1/2: rótulos do fingerprint.
4. Medir WebGPU: identidade **reduzida** (não NVIDIA “cheia”); limites podem continuar reais.
5. Confirmar CPU/RAM, canvas/audio conforme predefinição.
6. Ao vivo + F5 + abas em 1 perfil.
7. Abrir 10 temporários; fechar todos; sem órfãos `chrome.exe` do lote.
8. Registrar `navigator.webdriver` (esperado `true` no Avançado com CDP).

Não declarar sucesso só pelo Linux.
