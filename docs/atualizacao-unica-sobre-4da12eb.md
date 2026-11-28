# Meu Navegador Studio 0.4.9 — complemento sobre a fonte 4da12eb

> Documento recebido com o ZIP. A implementação final e os resultados observados no Windows estão na [homologação do Studio](homologacao-client-rects-160.md).

**Base exata:** `MEU-NAVEGADOR-STUDIO-FONTE-4da12eb.zip` fornecido pelo usuário, `integracao/privacidade-049`, commit informado `4da12eb`.
**Escopo:** código-fonte de uma única atualização para revisão do Codex. Não é instalador nem release homologada.

## Mudanças no código

1. **Client Rects Noise (experimental):** implementação local MV3, `document_start`, `MAIN` world, todas as páginas/quadros compatíveis. O lançador prepara a extensão por perfil antes de abrir o Chromium 160, nos modos Normal e Avançado. O mesmo algoritmo modifica somente a leitura JS de `Element` e `Range` (`getBoundingClientRect` / `getClientRects`). Elementos sem fragmentos, `display:none`, `visibility:hidden`, `content-visibility:hidden`, e `Range` colapsado preservam a geometria nativa. Deslocamento e dimensão são alterados sutilmente em caixas visíveis positivas; não modifica DOM, estilos, layout, hit-testing ou seleção de texto. A lista mantém `.item()`, indexação, iteração e `instanceof DOMRectList` nos testes básicos. Desligar Noise prepara script neutro para não deixar a configuração anterior ativa.
2. **Normal → Avançado:** `clientRectsNoise` é salvo na `IdentitySettings` e copiado integralmente via `identidadeNormal`; em predefinições individuais existe `clientRects: off/noise`. Configurações antigas sem o campo migram para Off.
3. **MAC e Device Name:** agora há campos manuais validados e persistidos no Normal (`macAddress`, `deviceName`) e em predefinições independentes do Avançado (`enderecoMac`, `nomeDispositivo`). Estes dados são **metadados locais de referência**. Não há alteração da placa de rede, do hostname do Windows ou uma API web inventada para divulgá-los. O Dolphin documenta que os sites comuns não têm acesso a tais valores.
4. **Sem regressão intencional:** as rotas SOCKS5, proteção de portas com/sem proxy, mídia, cookies, WebRTC nativo, F5, Ao vivo e Inspector não foram reescritos. O código dos recursos permanece no estado da fonte `4da12eb`.

## Validação executada neste ambiente

- `tsc` isolado para `src/shared/client-rects-runtime.ts`: passou.
- Compilação sintática TypeScript/TSX dos oito arquivos TypeScript/TSX novos ou alterados: passou.
- Teste real com Chromium 144 Linux, injetando **o script** antes de uma página de teste: passou para conteúdo oculto (0, 0, 0, 0), invisível, `Range` colapsado, leitura visível alterada e consistência de `item()`/índice/iteração. Esse teste **não** valida o carregamento da extensão no executável Windows 160.
- Validação Node em módulos compartilhados compilados (`validateIdentity`, `identidadeDaPredefinicao`) e preparação/desativação da extensão: passou.
- Não foi possível executar os 109 testes, o build completo do Electron nem a abertura do executável Chromium 160 no Windows aqui, pois o ambiente não contém as dependências instaladas e o motor Windows.

## Pendências reais antes de uma release

- **Client Rects Noise:** precisa do ensaio Windows `node tests/release-checks/client-rects-windows.mjs` com `STUDIO_PRIVACY160_CHROME` apontando para o `chrome.exe` do motor real. Depois validar **também pelo Studio Normal e Avançado**, preservando seleção de texto, geometria de elementos ocultos e comportamento de extensões já instaladas. O uso de extensão JS é um compromisso técnico e **não equivale a um patch no Blink**. Não deve ser vendido como indetectável ou paridade completa com Dolphin ClientRects 2.0.
- **WebRTC IP Manual arbitrário:** não implementado. O Chromium disponível oferece políticas nativas de transporte e interfaces, mas não um recurso para emitir um IP ICE arbitrário com tráfego correspondente. Simular o texto do candidato com uma extensão seria uma solução enganosa. Requer mudanças no motor/libwebrtc e ensaios STUN/TURN. O campo não foi criado como opção que aparenta funcionar.
- **MAC e Device Name:** metadados editáveis, não mascaramento de hardware/OS (que não é necessário nem possível para sites web comuns por essa via).
- **Audio Noise** e **WebGL Metadata Mask:** as opções já existentes permanecem. A evidência do relatório anterior não comprova efeitos adicionais para todas as amostras. O Codex deve validar resultados com amostras nativa/Noise e metadados efetivamente divulgados, sem confundir flags com medições.
- Revisar `.item.call()` de `DOMRectList`, `Symbol.toStringTag`, reentrância, frames de origem especial e CSP no Chromium real. Um shim JS pode ser identificado e não altera APIs internas do Blink.

## Integração para Codex

Usar a branch existente `integracao/privacidade-049`, começando do commit `4da12eb` **ou do commit posterior que o tenha incorporado**. Aplicar o arquivo `PATCH-ATUALIZACAO-UNICA-4da12eb.patch` por diferenças, nunca sobrescrever o repositório inteiro com o ZIP. Conferir conflitos e commit apenas após TypeScript, build, 109 testes herdados + novos e QA Windows.

**Não publicar, instalar ou anunciar como Dolphin completo antes de comprovar os requisitos restantes.**
