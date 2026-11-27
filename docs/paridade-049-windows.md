# Paridade dos controles no Studio 0.4.9

Continuação da branch `integracao/privacidade-049`, base `fdb0b79`. O motor verificado nos ensaios Windows é o Chromium 160.0.8176.0. A tabela distingue o alcance do editor e a observação feita por uma página. Os ensaios usam catálogos sintéticos independentes da instalação pessoal.

| Superfície | Normal e Avançado | Limite da evidência |
|---|---|---|
| WebRTC | Ambos aceitam herdar a rota, Real, Desativado, Somente proxy, restringir UDP fora do proxy e as políticas de interface pública ou pública e privada padrão. As duas últimas passam a ser selecionáveis também na predefinição compartilhada. | Rota incompatível é rejeitada. O teste de página tenta criar uma conexão. O teste de predefinições verifica tradução e rejeição de conflitos. Não houve negociação STUN/TURN entre computadores. |
| Canvas e áudio | Os dois modos aceitam os controles existentes de leitura nativa, Noise e Block. | A página do ensaio F5 testa o bloqueio da leitura Canvas. Os caminhos individuais de áudio e exportação continuam sem comparação integral. |
| WebGL Image e Info | A predefinição compartilhada expõe Noise/Off da imagem e proteção dos metadados. O editor Normal também expõe as opções gráficas detalhadas. | Falta equivalência da seleção manual de quatro rótulos no editor de predefinições e medição de todos os formatos nos dois modos. |
| WebGPU | Real, Reduzido e Bloquear na predefinição. | O ensaio consulta um adaptador com bloqueio ativo. Permanecem sem homologação todas as diferenças entre os níveis Real e Reduzido. |
| Client Rects | Geometria nativa nos dois modos. A configuração legada de Range é separada. | O código local de Blink consulta os quadriláteros do layout em Range e possui outro caminho em Element. Não foi identificado controle geral de Noise aplicável às duas APIs no motor distribuído. |
| CPU e memória | Normal expõe limites individuais; a predefinição do Avançado expõe redução. | A disponibilidade de uma combinação no catálogo não comprova aplicação em página e worker. |
| Resolução e escala | Normal permite definir a apresentação; Avançado também tem configuração de janela. | Tamanho de janela não comprova resolução de tela ou escala. Sem homologação valor a valor. |
| Idioma e fuso | Há configuração regional nativa e por rota no projeto. | O caminho rápido do Avançado difere do Normal. Não há medição de paridade de todas as escolhas desde a primeira página. |
| Geolocalização | Preservar, perguntar e bloquear na predefinição compartilhada. O editor Normal tem decisões adicionais por origem. | O ensaio de página confirma bloqueio. Permitir depende de origem e Windows. Coordenadas e precisão permanecem sem equivalência geral demonstrada. |
| Fontes e Unicode | Redução disponível na predefinição; o editor Normal também admite famílias e opções de script. | Não há equivalência geral de famílias arbitrárias nem de métricas de todos os scripts. |
| Dispositivos de mídia | Permissões existentes continuam aplicáveis. Normal também permite configurar quantidades. | As quantidades de dispositivos não foram homologadas nos dois modos. |
| Do Not Track | Ambos podem solicitar DNT antes da primeira página usando preferências por perfil. O Normal mantém ainda a opção explícita de desligar. | O cabeçalho expressa uma preferência. Não obriga o site a respeitá-la. |
| Cookies de terceiros | Bloqueio de cookies não particionados ou retorno ao estado anterior. Ambos usam o mesmo armazenamento reversível. | A prova usa um cookie sintético, um pedido primário de controle e um iframe de outro site. Não cobre todas as exceções por domínio ou cookies particionados. |
| Rede local e portas | Bloqueio das permissões de acesso à rede local e loopback em ambos. | A medição consulta as permissões do Chromium. Não é um firewall ou bloqueio de todas as portas. |
| MAC e nome de dispositivo | Nenhum seletor nos dois modos. | Sem mecanismo correspondente para controlar esses valores nas páginas comuns. |
| User-Agent e plataforma | Identificação vinculada ao motor. O Normal dispõe de verificação nativa e opções adicionais de apresentação. | Sem uma nova comparação de todos os Client Hints e contextos neste lote. |

## Inicialização

O Avançado reservava uma porta efêmera, liberava-a e só depois iniciava o Chromium. A sondagem HTTP aceitava qualquer resposta de sucesso naquele endereço. Agora o próprio processo vincula a porta e o Studio espera o identificador completo e novo daquele perfil em DevToolsActivePort. A conexão e a leitura do registro compartilham um só prazo. Solicitações simultâneas de verificação dos mesmos binários compartilham o cálculo SHA-256.

O registro anterior do Normal apontou que o Windows não apresentou a janela no prazo do auxiliar. Não há captura histórica suficiente para atribuir aquela espera específica à disputa de porta do Avançado. O Normal continua iniciando sem esse canal de controle.

## Limites técnicos específicos

O mapeamento nativo em `third_party/blink/common/peerconnection/webrtc_ip_handling_policy.cc` seleciona interfaces e restringe transportes. Não oferece campos para atribuir um IP manual ou Altered aos candidatos ICE. As APIs de geometria em `third_party/blink/renderer/core/dom/range.cc` e `element.cc` retornam geometria de layout. Nenhuma simulação de endereço ou de geometria foi introduzida. A fonte nativa consultada não substitui uma medição do binário distribuído.

## Defeitos reproduzidos e corrigidos

- O Chromium do modo Normal encerrou com status Windows 0x80000003 antes da primeira janela ao usar um layout explícito. Uma execução com diagnóstico local identificou feature_list.cc, linha 466. A abertura comum e o complemento do Normal registravam o mesmo ensaio Privacy160DesktopLayout com parâmetros. A inicialização do Chromium exige uma associação única. Removida a segunda emissão. A página e o worker dos dois modos voltaram a confirmar o caso de quatro CPUs e oito GiB; a página confirmou também 1920 × 1080.
- A criação com uma referência de catálogo apagava políticas de fontes, áudio, Canvas e GPU do perfil; também habilitava a divulgação da versão completa. A integração agora preserva o estado de privacidade solicitado. Os rótulos gráficos importados continuam disponíveis na referência. A escolha do tamanho da janela do catálogo preserva as dimensões nativas da tela quando o usuário não solicitou um layout. Perfis já salvos não foram regravados.
- Corrigida a expectativa do teste de preservação de escolhas explícitas: ele verificava que as escolhas de Noise e fontes desapareciam. Agora verifica sua presença, a manutenção de rótulos expressamente escolhidos e a ausência de ampliação automática da divulgação do User-Agent. Os testes de aceitação do catálogo em página não tiveram suas asserções relaxadas.
- No fechamento, o Studio preserva a mensagem específica do auxiliar do Windows. O auxiliar distingue janela ainda presente após o pedido de fechamento e processo ainda ativo depois de desaparecer a janela. Para diagnósticos sintéticos opcionais, o lançamento pode registrar somente nome de arquivo de origem e linha de uma asserção fatal, sem gravar a saída bruta do Chromium.

## Aceitação no Windows

- TypeScript, build e 96 testes de módulos passaram, sem testes ignorados. A interface rodou no Chromium 160.0.8176.0.
- O teste do aplicativo empacotado verificou NSIS, blockmap e latest.yml, criação e edição de perfis, isolamento dos catálogos e continuidade do Avançado durante operações no Normal. Nenhuma instalação foi efetuada.
- Nos dois modos a página confirmou DNT em JavaScript e HTTP, presença do cookie primário, ausência do mesmo cookie no iframe de terceiro, WebRTC bloqueado e as três permissões locais negadas. Esse teste entrou no workflow Windows.
- Duas rodadas iniciais do Avançado confirmaram dez processos com janela. O Inspector Normal confirmou duas rodadas de dez documentos e dez fechamentos. Após a correção do layout, o critério estrito do catálogo automático passou com dez configurações medidas em duas aberturas. O total importado continua sendo 2.000.
- A migração sintética conferiu separadamente saída normal e saída completa, cookies persistentes e cookies de sessão. A repetição confirmou a mesma expiração do controle original e passou. A primeira tentativa sob carga falhou ao fechar o motor de origem.
- Em outra repetição do Inspector o auxiliar retornou código 7 após observar que a janela fechou e o processo continuou ativo. Em uma medição do catálogo, o processo iniciou mas não confirmou a conexão de controle do Playwright em 20 segundos. A troca para um contexto persistente reproduziu o timeout e foi retirada. O limite de espera permanece inalterado. A causa interna desses atrasos ainda está indeterminada.
- Duas centrais sintéticas bloqueadas no encerramento precisaram de intervenção após verificar o marcador do catálogo, o PID e a ausência dos respectivos processos Chromium. Esses ensaios contam como falhas.
- Publicação bloqueada até que a abertura e o encerramento sejam confiáveis sob carga. As evidências estão em D:\MeuNavegadorLab\qa160\continuacao-fdb0b79.

Na fonte final, o ensaio manual isolado voltou a passar em vinte aberturas com dez perfis, comparando a página e o worker. A rodada final dos ensaios SOCKS5, F5/Ao vivo e bloqueios de rede também passou nos dois modos. Permanecem registradas as falhas das execuções concorrentes.
