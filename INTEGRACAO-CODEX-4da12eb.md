# Integração da atualização única sobre o commit 4da12eb

> Documento recebido com o ZIP. A implementação final e os resultados observados no Windows estão na [homologação do Studio](docs/homologacao-client-rects-160.md).

O ZIP contém a fonte completa **e** um único patch incremental `PATCH-ATUALIZACAO-UNICA-4da12eb.patch`.

- Base de trabalho: `integracao/privacidade-049`, `4da12eb` ou posterior.
- Fazer backup e verificar `git status`.
- Primeiro ler `docs/atualizacao-unica-sobre-4da12eb.md`.
- Preferir `git apply --check PATCH-ATUALIZACAO-UNICA-4da12eb.patch`, depois `git apply` se a base coincidir. Havendo conflito, mesclar trechos manualmente **sem sobrepor** o código posterior.
- Validar via `npm run typecheck`, `npm run build`, `npm run test:modules`, `npm run test:ui` e `node tests/release-checks/client-rects-windows.mjs` com `STUDIO_PRIVACY160_CHROME` apontando ao motor no Windows. QA adicional de Normal e Avançado com o Inspector.
- Comprovar se `--load-extension` funciona no fork Chromium 160 e que ligar/desligar Client Rects afeta somente as leituras autorizadas; não extrapolar do Chromium 144 Linux.
- Rever os pontos da documentação sobre WebRTC IP manual, MAC, Device Name, Audio Noise e WebGL Metadata. **Não declarar implementação de motor que não existe**.
- Não instalar nem publicar release sem homologação e aprovação; preserve os backups, SOCKS5, F5, Ao vivo, Inspector, proteção de portas, hardware e predefinições.
