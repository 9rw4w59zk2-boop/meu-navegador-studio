# Relatório — consistência gráfica WebGL/WebGPU

**Base:** `fix/avancado-portas-cdp-individuais-160` @ `ed610bb`  
**Branch:** `cursor/grafico-webgl-webgpu-0e73`  
**Versão pacote:** `0.4.10-rc.1` (sem release definitiva)

## Problema observado (Windows, Modo Avançado)

| Perfil | Fingerprint | WebGL | WebGPU | webdriver |
|---|---|---|---|---|
| Teste 1 | dolphin-5665 | AMD Radeon RX 550 (rótulos OK) | NVIDIA Ampere | `true` |
| Teste 2 | dolphin-5663 | Intel Graphics (rótulos OK) | NVIDIA Ampere | `true` |

CPU/RAM e WebGL 1/2 corresponderam. A divergência era WebGL personalizado × WebGPU do motor.

## Causas comprovadas

1. **Integração Studio:** `applyNormalCatalogGraphics` aplicava `webglLabels` e **zerava** `graphics`, desfazendo o WebGPU Reduzido das predefinições Avançado (`graficos: on` → `graphics: 'reduced'`). Resultado: WebGL declarado + WebGPU Real → `adapter.info` do host (NVIDIA).
2. **Hardware multi-GPU:** WebGL e WebGPU podem escolher adaptadores diferentes no Chromium; isso é legítimo. O Studio não deve inventar `adapter.info`.
3. **webdriver:** diferença Chromium direto × Avançado documentada em auditoria de flags (`--remote-debugging-port` / CDP). **Sem** ocultação de automação nesta correção.

## Correções implementadas

| Arquivo | Mudança |
|---|---|
| `src/shared/normal-catalog-graphics.ts` | Mantém/aplica `graphics: 'reduced'` com rótulos; respeita bloqueio WebGPU; `diagnoseCatalogGraphicsConsistency` |
| `src/main/profile-manager.ts` | Aplica gráficos do recibo sempre que `receipt.graphics` existe |
| `src/main/advanced-webgpu-policy.ts` | Verifica política × leitura (sem spoof) |
| `src/main/identity-policy-audit.ts` | Expõe `graphicsConsistency` no audit |
| testes + docs | Expectativas e auditoria atualizadas |

**Não feito:** falsificar WebGPU, alterar Chromium 160, fingerprints JSON, anti-detect webdriver, merge em `main`.

## Testes

- Linux (este ambiente): `npm ci`, `typecheck`, `build`, `test:modules` — ver JSON anexo.
- Windows + Chromium 160 real: **pendente** (sem VM Windows nesta sessão). Usar checklist em `VALIDAR-GRAFICO-WINDOWS.md`.

## Limitações restantes

- Reduzido WebGPU limita identidade; não replica strings AMD/Intel no `adapter.info`.
- Ensaio de 10 perfis / Ao vivo / F5 / órfãos exige Windows com Privacy160 instalado.
- `navigator.webdriver === true` no Avançado permanece esperado sob CDP.
