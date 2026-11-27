# Integração de privacidade do Studio 0.4.9 no Windows

Fonte inicial `4a2020b`, branch `integracao/privacidade-049`. Homologação pela fonte compilada, com Electron e Chromium 160.0.8176.0 reais, catálogos temporários e páginas de teste locais. O smoke de interface utiliza respostas de serviço simuladas. O ensaio de migração utiliza o Chromium 159 somente para criar uma origem descartável. A instalação de uso pessoal ficou fora dos ensaios.

## Integração

| Arquivos | Alteração |
|---|---|
| `src/shared/advanced/privacidade.ts` | Valida as opções extras e a cópia da identidade com o contrato do Normal. Aceita predefinições antigas. Verifica a compatibilidade com a rota do destino. |
| `src/shared/bridge.ts`, `src/preload/index.ts` | Expõem ao editor uma lista de origens e operações de leitura para identidade e políticas de mídia. |
| `src/renderer/advanced/telas/PredefinicoesPrivacidade.tsx` | Integra a cópia do Normal e os controles de CPU, memória, janela, idiomas, fuso, fontes e dispositivos sintéticos. |
| `src/renderer/IdentityEditor.tsx`, `MediaEditor.tsx`, `ProfileList.tsx` | Restauram a identidade copiada e as políticas de câmera e microfone no formulário. |
| `src/main/advanced/native-profiles.ts` | Encaminha as políticas copiadas de câmera e microfone na criação transacional do perfil. |
| `src/main/external-engine.ts` | O argumento nativo de fuso passa pelo construtor comum de opções. Uma região consultada no Avançado respeita o fuso manual. |
| `tests/studio-privacy-normal-advanced-bridge.test.mjs`, `tests/ui/normal-fixture.mjs` | Cobrem compatibilidade das predefinições, validação, cópia e API de leitura. |
| `tests/release-checks/local-network-windows.mjs`, `privacy-surfaces-windows.mjs` | Medem as APIs em páginas reais, verificam a cópia pela interface e reiniciam o Studio para conferir persistência. |
| `tests/release-checks/advanced-batch.mjs`, `migration-160.mjs` | Conferem a seleção das duas abas no lote e o código de saída da origem histórica antes de interpretar seus arquivos. |

O ZIP trouxe cópias de arquivos de uma base anterior. A integração preservou a abertura autenticada pelo endpoint do perfil, as políticas atuais de WebRTC, os controles de cookies e o registro de restauração das permissões de rede local. O controle de Client Rects proposto dependia de um efeito de subpixel sem comprovação no Windows. A cópia abrange identidade e políticas de mídia do perfil. Decisões concedidas por site, conteúdo dos sites, credenciais e proxy pertencem ao perfil de destino.

## Leituras do Chromium

| Recurso | Evidência e alcance |
|---|---|
| Cópia e persistência | A interface salvou uma predefinição com a identidade de um perfil Normal. Após encerrar e reabrir o Studio, o teste comparou o objeto de identidade completo e as políticas de mídia com a origem. Um novo perfil Avançado usou essa cópia. |
| CPU e memória | Ambos os modos apresentaram 4 CPUs e 4 GiB no fluxo da cópia. O catálogo manual passou por 20 aberturas com dez pares, duas por perfil, verificando página e worker. |
| Idioma e fuso | Antes da correção, uma página no Avançado informou America/Sao_Paulo apesar de Europe/Paris salvo. Depois da correção, o primeiro documento de teste nos dois modos recebeu fr-FR e Europe/Paris. |
| Janela e tela | Ambos os modos apresentaram janela de 1024 × 680 DIP e tela de 3440 × 1440 no cenário de monitor nativo. No cenário explícito do catálogo, a página confirmou tela de 1920 × 1080 nos dois modos. |
| Canvas e WebGL | No campo uniforme de 64 × 32, o modo nativo devolveu a cor esperada. Com Noise, a leitura do Canvas e a leitura direta WebGL 2 mudaram nos 2.048 pixels. A exportação WebGL gerou PNG nos dois casos. No ensaio de fidelidade, WebGL 1 e 2 devolveram o pixel vermelho esperado. O Canvas bloqueado lançou SecurityError. Outros formatos e caminhos de exportação continuam fora dessa medição. |
| WebGL Metadata | Nos dois modos de trabalho, os campos públicos devolveram WebKit e WebKit WebGL na leitura nativa. A extensão de identificação detalhada já estava indisponível na amostra nativa e continuou indisponível na protegida. Esta comparação não distingue o efeito adicional de Mask. |
| WebGPU | O adaptador estava disponível nos modos real e reduzido. As informações de fabricante e arquitetura, preenchidas no real, ficaram vazias no reduzido. Com bloqueio, a página ficou sem adaptador. A cobertura não inclui workloads de computação. |
| Áudio | O render offline nativo funcionou. Block gerou NotAllowedError. Noise foi salvo e aplicado ao lançamento, mas a amostra constante não revelou alteração numérica. Efeito de Noise não comprovado por essa medição. |
| Client Rects | A seleção de texto internacional foi preservada e Range retornou largura positiva (121,28125 px na amostra). Noise e redução de precisão não foram oferecidos. |
| Fontes | Georgia carregou via FontFace local no modo nativo e deixou de carregar com a lista reduzida. O ensaio não identifica por si só a fonte efetivamente usada para cada glifo. |
| Dispositivos de mídia | Com consentimento simulado somente para a origem de teste e dispositivos sintéticos, a página enumerou duas câmeras, duas entradas e duas saídas de áudio em cada modo. A prova não exigiu captura de mídia real. |
| Permissões | A página confirmou geolocalização negada com bloqueio, WebRTC bloqueado e as três consultas de rede local negadas. A política copiada de bloqueio de câmera e microfone também apareceu como denied no Avançado. Não houve ensaio de coordenadas físicas, STUN/TURN público ou de todas as rotas WebRTC. |
| DNT e cookies | DNT 1 apareceu em JavaScript e no cabeçalho HTTP. O site primário recebeu seu cookie e a requisição do iframe de terceiro chegou sem o cookie de controle em ambos os modos. |

## Estabilidade e limites

- TypeScript e build passaram. A suíte de módulos concluiu 101 testes, todos aprovados. O smoke React terminou sem erros de console.
- Normal completou dois ciclos de dez perfis simultâneos, com dez visitas ao Inspector e dez fechamentos em cada ciclo. O histórico confirmou os novos documentos.
- No Avançado, o Windows confirmou dez processos principais e dez janelas. Os perfis ficaram abertos durante a observação de 30 segundos, inclusive durante a abertura e o fechamento de um perfil Normal adicional. O ensaio alternou a aba ativa entre duas páginas. F5 fixo e aleatório produziram novas requisições das páginas e o botão Ir para Ao vivo abriu o painel.
- SOCKS5 passou com três perfis simultâneos e rotas controladas independentes. A bancada verificou resolução de nomes no gateway, autenticação válida e recusa de credencial inválida. HTTPS foi acrescentado pela interface. Não houve uso de credenciais pessoais nem de provedores públicos.
- Houve ocorrências intermitentes de abertura sem janela no prazo e de fechamento com código 7 (janela fechada, processo ainda ativo no prazo da verificação). Os ciclos aprovados não explicam essas ocorrências. O tempo de espera do produto foi mantido.
- **Catálogo em lote reprovado.** A seleção manual passou. No outro roteiro, depois da prova de página e worker, uma invocação do Chromium para encaminhar uma URL ao perfil gerenciado terminou com `0x80000003` e `DCHECK` em `service_worker_registration.cc:114`. O registro identifica o processo da invocação. A causa interna e o estado do navegador principal naquele instante permanecem indeterminados.
- **Migração histórica sem homologação.** Em execuções distintas a origem sintética 159 encerrou com NetLog incompleto ou sem `Default/Preferences`. A verificação parou antes da comparação final dos dados no destino. A integridade de uma migração real de cookies de sessão permanece sem comprovação.
- Os testes da fonte Windows não abrangem instalação de um novo NSIS, atualização em uma instalação real ou E2E Linux. Nenhuma publicação ou instalação foi executada.
- Ao final, a consulta de processos do Windows encontrou zero processos Chrome, Electron ou Crashpad com caminho de executável ou linha de comando associado às duas raízes de QA. A consulta ficou limitada aos processos identificáveis desses ensaios.
