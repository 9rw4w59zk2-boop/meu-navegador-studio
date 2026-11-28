# Correção de regressão — preservar WebGPU ao aplicar catálogo

Base: `cursor/grafico-webgl-webgpu-0e73` @ `5203747`.

A homologação Windows dessa candidata demonstrou que o pedido **WebGPU Real**
era transformado silenciosamente em **Reduzido** quando uma referência WebGL
do catálogo era aplicada. Os valores WebGL 1/2 e CPU/RAM passaram; a alteração
de WebGPU Real, porém, reprova a candidata para lançamento.

## Contrato de aplicação corrigido

| Preferência salva antes da seleção do catálogo | Política mantida após criar o perfil |
|---|---|
| Real (`graphics: undefined`) | Real, com adapter.info nativo |
| Reduzido (`graphics: 'reduced'`) | Reduzido, sem identificadores completos |
| Bloqueado (`restrictions: ['webgpu']`) | Bloqueado |
| Gráficos compatíveis (`graphics: 'compatible'`) | A criação recusa conflito com rótulos WebGL declarados; usuário precisa ajustar explicitamente |

Rótulos WebGL seguem aplicados a partir do recibo do catálogo. A diferença
eventual entre WebGL declarado e WebGPU real é **diagnosticada, não ocultada**
nem tratada automaticamente como fraude. GPUs distintas podem coexistir no
mesmo computador. Não alteramos as 2.000 fingerprints originais.

## Homologação pendente

Executar no Windows com Chromium `160.0.8176.0` aprovado:
`npm ci`, `npm run typecheck`, `npm run build`, `npm run test:modules`,
`node --test tests/studio-catalog-graphics-consistency.test.mjs tests/studio-catalog-webgl-native.test.mjs`.

Usar perfis **temporários**: WebGPU Real + referência AMD, Reduzido + Intel,
Bloqueado + Intel; confirmar WebGL 1/2, GPUAdapter.info, CPU/RAM, Ao vivo,
F5, dez janelas e encerramento. Conferir que a preferência original foi
preservada tanto na identidade salva quanto nos argumentos de lançamento.

**Não publicar** sem validação real no Windows. O resultado `webdriver` e
os alertas Jungle/Diver não são objeto desta correção.
