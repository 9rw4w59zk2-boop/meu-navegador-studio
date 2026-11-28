# Studio 0.4.9 — verificação final no Windows

Base `e4070d5`, branch `integracao/privacidade-049`. O ensaio usou o aplicativo empacotado, o Chromium 160.0.8176.0 e catálogos sintéticos. A instalação habitual e os perfis do usuário ficaram fora dos ensaios.

## Primeira janela

No pacote anterior, quatro reinícios com catálogo em um caminho comum passaram. Ao aumentar a profundidade do caminho, o mesmo pacote encerrou o Chromium antes da primeira janela com `0xffff7001` em `database.cc:1285`. O catálogo e os dados permaneceram no mesmo lugar durante a comparação. A correção fornece ao Chromium um caminho curto do Windows quando há risco de ultrapassar MAX_PATH e verifica se ele aponta para a pasta original. O UUID continua determinando o padrão individual das superfícies. Se faltar um caminho curto utilizável, a abertura informa o problema.

Um segundo defeito aparecia quando Client Rects estava ativo. Mesmo com a pasta do perfil abreviada, o Chromium resolvia o caminho físico do script da extensão, com 266 caracteres, e informava que não conseguia carregar o JavaScript. A janela aparecia, mas a primeira requisição de verificação não chegava ao Inspector. A extensão agora usa um nome de script menor quando necessário. Para novas extensões em caminhos mais profundos, usa um subdiretório compacto identificado como pertencente ao Studio. O código de geometria e a grade de ⅛ px permanecem os mesmos.

O Inspector distingue as etapas de verificação sem registrar URLs, tokens ou dados da página. Uma abertura que falha e cujo processo continua ativo após a tentativa de fechamento é apresentada como erro. Os registros históricos que continham apenas expiração do prazo de janela não permitem atribuir todos os incidentes à mesma causa.

## Migração do Chromium 159

A origem sintética encerrou com `0x80000003` em `service_worker_registration.cc:114` antes da cópia. O Chromium registrou a falha da verificação de estado `status == Status::kUninstalling`. No catálogo profundo, o caminho físico do manifesto do banco de Service Worker chegava a 266 caracteres. Usar um caminho curto para a mesma origem permitiu comparar o 159 e sua cópia no 160. A relação com o caminho foi reproduzida. A sequência interna exata que levou à transição de estado não foi instrumentada.

O teste usou três combinações de restauração e encerramento, com duas leituras por motor. Comparou as leituras HTTP dos cookies HttpOnly, a aba restaurada, localStorage e sessionStorage. Verificou também os hashes da árvore original. O cookie persistente e os dados da aba sobreviveram. Quando o 159 conservou o cookie de sessão no disco após o encerramento completo, o 160 o apresentou na primeira abertura migrada. O fechamento da última janela expirou o cookie nos dois motores. Dados já expirados e chaves vinculadas incompatíveis ficam fora da garantia de migração.

## Controles e limites

| Controle | Evidência e limite |
|---|---|
| WebRTC | A página verificou o bloqueio nos dois modos. O motor oferece políticas de interface, transporte e rota. Anunciar um endereço ICE arbitrário com comunicação correspondente exigiria suporte do motor/libwebrtc e infraestrutura de rede compatível. |
| MAC e Device Name | Os campos são referências locais persistentes copiadas do Normal ao Avançado. Nenhuma operação modifica a placa de rede ou o hostname do Windows. Sites comuns não recebem esses campos do Studio. |
| Client Rects | A página mediu 170 px para uma caixa com largura CSS de 170,047 px, manteve a geometria vazia em zero e preservou seleção internacional nos dois modos. A proteção se aplica às leituras em documentos atendidos pela extensão. |
| Audio Noise e WebGL | O ensaio compara medições nativas e protegidas em WebGL 1/2, áudio offline e exportação. A evidência cobre as amostras e o adaptador testados. |
| CPU, memória, idioma, fuso e resolução | A cópia Normal → Avançado expôs 4 CPUs, 4 GiB, fr-FR, Europe/Paris e janela de 1024 × 680 nos dois modos. A tela reportada foi 3440 × 1440. |
| Fontes, mídia, geolocalização e WebGPU | Permissões e consultas dependem da política, origem, hardware e Windows. Os ensaios de superfícies distinguem a existência da API, a permissão e o valor observado. |
| Cookies e acesso local | DNT em JS/HTTP, envio de cookie primário, bloqueio do cookie de terceiro e negação das permissões de rede local observados em página. Proteção de portas e SOCKS5 mantêm o escopo da homologação anterior. |
| Canvas, UA, plataforma, F5, Ao vivo e Inspector | A implementação de cada recurso e os limites de cobertura anteriores constam de `paridade-049-windows.md` e `homologacao-client-rects-160.md`. A entrega não amplia esses limites. |

## Como reproduzir

No Windows, aponte `STUDIO_QA_ROOT` para uma pasta de QA. Para o caso profundo, use uma localização em que o diretório do perfil criado tenha aproximadamente 230 caracteres. Os testes exigem o executável Studio empacotado e criam um catálogo isolado. Execute separadamente `normal-first-window.mjs`, `local-network-windows.mjs`, `privacy-surfaces-windows.mjs` e `migration-160.mjs` em `tests/release-checks`, passando o caminho do executável. O último também exige o motor 159 de referência com hash correto.

## Resultado no pacote final

TypeScript, build e empacotamento NSIS x64 passaram. Com o catálogo profundo, quatro inicializações da central completaram sete aberturas e fechamentos Normais. Em outro ensaio, a página confirmou as políticas no Normal e no Avançado após copiar e persistir a predefinição. No catálogo comum, o teste que anteriormente registrava a falha intermitente concluiu as seis medições de superfícies. A proteção de áudio produziu diferenças em 2.012 de 2.048 amostras tanto na leitura do canal quanto na cópia, em ambos os modos.

Os três cenários de migração passaram, assim como os testes direcionados de integridade da origem e da extensão. O ensaio SOCKS5 verificou rotas independentes, recusa de autenticação e bloqueio de porta. F5 e Ao vivo mantêm a evidência da homologação anterior. A suíte geral de 113 casos não foi repetida.

A candidata está pronta para lançamento dentro desse escopo. A aprovação está limitada aos caminhos, dados sintéticos e hardware testados. Nenhuma instalação ou publicação foi realizada.
