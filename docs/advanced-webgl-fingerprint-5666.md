# Aplicação de WebGL de fingerprint no Modo Avançado

A V8 provou que a seleção e o lote de registros estão disponíveis, mas o teste externo mostrou `WEBGL_debug_renderer_info` não utilizável, com fallback de precisão de shaders.

A hipótese isolada por esta alteração é a colisão entre `webglExport` Noise do preset reforçado e os metadados nativos da referência. No perfil experimental, o catálogo mantém a prioridade dos rótulos WebGL, com a política de **WebGL Image Off** usada no Normal aprovado. Canvas e Audio Noise permanecem conforme as preferências do usuário.

Na abertura rápida do Avançado, que antes não validava os rótulos, agora se lê WebGL 1 e 2 **antes de abrir o site externo** e se compara os quatro nomes declarados. Um resultado ausente ou divergente interrompe a abertura do perfil com erro explícito, sem afirmar que a fingerprint foi aplicada.

Não altera os arquivos originais das fingerprints, a GPU física, o WebGPU, Playwright/CDP, políticas de automação ou a instalação principal. Se a verificação falhar, o problema ainda exige investigação nativa em Windows; não considere a execução homologada só pelos testes de módulo.

Para homologar: em laboratório isolado, conferir a identidade salva por perfil, rodar dez perfis e observar WebGL 1/2, verificando qual registro corresponde a cada UUID. Depois realizar testes de site separadamente.

## Relatório JSON de homologação dos dez perfis

No Modo Avançado, abra os dez perfis e use a ação existente **Exportar teste de fingerprints**.
A exportação `studio-fingerprint-trial-v2` traz `profileId` (UUID), referência da
fingerprint, identidade solicitada, metadados lidos pelo navegador em WebGL 1/2
e os campos `status`/`issues` por perfil.

O campo `validation: "pass"` exige **exatamente dez perfis exportados**,
dez UUIDs distintos, dez referências de fingerprint distintas, WebGL 1 e 2
disponíveis em todos e correspondência exata de Vendor/Renderer e dos dois
rótulos unmasked. A ausência de leitura é falha, nunca sucesso. O relatório
também é salvo quando falha, para possibilitar o diagnóstico. A exportação
não valida automação nem faz alegações sobre GPU física/WebGPU.

Antes de homologar no Windows, executar:
`npm run typecheck`,
`node --test tests/studio-advanced-webgl-verification.test.mjs tests/studio-advanced-webgl-report.test.mjs tests/studio-5666-advanced-ten.test.mjs`
e `npm run build`. Em seguida medir o lote de dez no Chromium 160 aprovado,
sem instalar nada no computador de uso principal. A branch não deve ser
publicada enquanto não houver um JSON real com `validation: "pass"`.
