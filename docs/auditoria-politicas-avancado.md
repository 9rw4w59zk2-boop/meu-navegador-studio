# Auditoria das configurações aplicadas no Avançado

A intenção é saber **o que cada perfil selecionou, o que o Studio enviou ao Chromium e o que o navegador devolveu**. Não altera políticas, fingerprints ou detecção de automação.

No Studio compilado desta branch, abra perfis Avançados do catálogo e clique em **Salvar relatório das fingerprints** (não somente **Comparar Normal / Avançado**).

Para cada perfil com referência do catálogo o JSON agora contém:
- `profileId`, `fingerprint`, `requested`: recibo e subconjunto de valores salvos
- `savedPolicy`: resumo das políticas persistidas, inclusive WebGL Metadata (Mask/Declared), Image (Off/Noise), Canvas, Audio, WebGPU, WebGL 2, WebRTC, CPU/RAM, idioma e timezone
- `launch.status` e `launch.switches`: **argumentos de política do processo do Avançado capturados no momento de spawn**, somente enquanto esse perfil estiver aberto
- `observed` e `observationStatus`: valores JS medidos na página aberta, quando acessíveis

Os switches passam por uma allowlist para não exportar caminhos internos, URLs do proxy, senhas, tokens e extensões. Quando a medição não ocorre, os campos sinalizam indisponibilidade. O relatório não afirma que Noise ou bloqueio WebRTC estão efetivos só porque há um switch: isso exige ensaios específicos. No modo Normal, por não ser controlado pelo CDP, não se anuncia leitura JS como observação automatizada.

**Como interpretar:** compare `savedPolicy.webglMetadata` com as features `Privacy160DeclaredWebGL`/`Privacy160MaskWebGLMetadata` na string `--enable-features`; compare CPU/RAM com `--gp-private-hardware` e `observed.cpu/ram`. Não trate a presença de um argumento como prova de implementação por todos os processos/worker. A própria medição é de uma página do perfil.

Se o Avançado não tiver perfis do catálogo, o relatório contém uma lista vazia. Crie os perfis de forma intencional, sem recriação automática pelo diagnóstico.

Esta branch não está homologada até passar em build/testes de CI e um ensaio real no Windows. A saída não explica por si só Jungle/Diver.
