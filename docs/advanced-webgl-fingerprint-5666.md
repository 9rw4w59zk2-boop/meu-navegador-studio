# Aplicação de WebGL de fingerprint no Modo Avançado

A V8 provou que a seleção e o lote de registros estão disponíveis, mas o teste externo mostrou `WEBGL_debug_renderer_info` não utilizável, com fallback de precisão de shaders.

A hipótese isolada por esta alteração é a colisão entre `webglExport` Noise do preset reforçado e os metadados nativos da referência. No perfil experimental, o catálogo mantém a prioridade dos rótulos WebGL, com a política de **WebGL Image Off** usada no Normal aprovado. Canvas e Audio Noise permanecem conforme as preferências do usuário.

Na abertura rápida do Avançado, que antes não validava os rótulos, agora se lê WebGL 1 e 2 **antes de abrir o site externo** e se compara os quatro nomes declarados. Um resultado ausente ou divergente interrompe a abertura do perfil com erro explícito, sem afirmar que a fingerprint foi aplicada.

Não altera os arquivos originais das fingerprints, a GPU física, o WebGPU, Playwright/CDP, políticas de automação ou a instalação principal. Se a verificação falhar, o problema ainda exige investigação nativa em Windows; não considere a execução homologada só pelos testes de módulo.

Para homologar: em laboratório isolado, conferir a identidade salva por perfil, rodar dez perfis e observar WebGL 1/2, verificando qual registro corresponde a cada UUID. Depois realizar testes de site separadamente.
